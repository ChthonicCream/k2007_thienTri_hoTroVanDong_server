#include <Arduino.h>
#include <ArduinoJson.h>
#include <WebSocketsClient.h>
#include <WiFi.h>
#ifndef ASSISTIVE_WOKWI
#include <WiFiManager.h>
#endif

#include "Motion.h"

#ifndef ASSISTIVE_SERVER_HOST
#ifdef ASSISTIVE_WOKWI
#define ASSISTIVE_SERVER_HOST "host.wokwi.internal"
#else
#define ASSISTIVE_SERVER_HOST "SET_SERVER_IP"
#endif
#endif

#ifndef ASSISTIVE_BENCH_PWM
#define ASSISTIVE_BENCH_PWM 0
#endif

#ifndef ASSISTIVE_LOCAL_BUTTONS
#if defined(CONFIG_IDF_TARGET_ESP32) && !defined(ASSISTIVE_WOKWI)
#define ASSISTIVE_LOCAL_BUTTONS 1
#else
#define ASSISTIVE_LOCAL_BUTTONS 0
#endif
#endif

#if ASSISTIVE_BENCH_PWM
#include <esp_arduino_version.h>
#if !defined(CONFIG_IDF_TARGET_ESP32)
#error "The original L298N pin map is for classic ESP32 only."
#endif
#endif

using namespace frame;

namespace {

constexpr uint16_t serverPort = 4000;
constexpr uint32_t telemetryPeriodMs = 500;
constexpr uint32_t heartbeatPeriodMs = 4000;
constexpr uint32_t handshakeTimeoutMs = 6000;
constexpr char namespaceConnect[] = "40/device,";
constexpr char namespaceEvent[] = "42/device,";
constexpr size_t maxMessageBytes = 12 * 1024;

WebSocketsClient socket;
Motion motion;
enum class LinkState { Disconnected, WaitingForOpen, Joining, Joined };
LinkState linkState = LinkState::Disconnected;
bool socketConfigured = false;
bool wifiWasConnected = false;
bool telemetryDirty = true;
uint32_t lastTelemetry = 0;
uint32_t lastHeartbeat = 0;
uint32_t handshakeStartedAt = 0;
char deviceId[20];
String exerciseId;

#if ASSISTIVE_BENCH_PWM
// Original classic ESP32 outputs. Start with a meter or logic analyzer only.
constexpr uint8_t motorPins[2][2] = {{13, 12}, {14, 27}};
constexpr uint8_t pwmResolution = 8;
bool pwmReady = false;

uint16_t pwmDuty(uint8_t speed) {
#if ESP_ARDUINO_VERSION_MAJOR >= 4
    // Preserve the server's 0–255 scale on the core's inclusive duty range.
    if (speed == UINT8_MAX) return 1U << pwmResolution;
#endif
    return speed;
}
#endif

#if ASSISTIVE_LOCAL_BUTTONS
// Archived classic ESP32 local jog buttons (active-low with INPUT_PULLUP).
struct ButtonBinding {
    uint8_t pin;
    uint8_t motorIndex;
    Direction direction;
};
constexpr ButtonBinding buttonBindings[4] = {
    {26, 0, Direction::Forward}, // Button 1: Motor 1 Forward
    {25, 0, Direction::Reverse}, // Button 2: Motor 1 Reverse
    {33, 1, Direction::Forward}, // Button 3: Motor 2 Forward
    {32, 1, Direction::Reverse}  // Button 4: Motor 2 Reverse
};
constexpr uint32_t buttonRefreshMs = 500;
int8_t activeButton = -1;
uint32_t lastButtonRefresh = 0;
#endif

bool hasPwm() {
#if ASSISTIVE_BENCH_PWM
    return pwmReady;
#else
    return false;
#endif
}

void setupOutputs() {
#if ASSISTIVE_BENCH_PWM
    pwmReady = true;
    for (const auto& pins : motorPins) {
        for (uint8_t pin : pins) {
            pinMode(pin, OUTPUT);
            digitalWrite(pin, LOW);
            if (!ledcAttach(pin, 5000, pwmResolution)) pwmReady = false;
        }
    }
    if (!pwmReady) {
        for (const auto& pins : motorPins) {
            for (uint8_t pin : pins) {
                ledcDetach(pin);
                pinMode(pin, OUTPUT);
                digitalWrite(pin, LOW);
            }
        }
        Serial.println("PWM setup failed. Using dry-run mode.");
    }
#endif
}

void applyOutputs() {
#if ASSISTIVE_BENCH_PWM
    if (!pwmReady) return;
    for (uint8_t i = 0; i < 2; ++i) {
        const Motor& motor = motion.motor(i);
        const auto& pins = motorPins[i];
        if (motor.direction == Direction::Reverse) {
            ledcWrite(pins[0], 0);
            ledcWrite(pins[1], pwmDuty(motor.speed));
        } else {
            ledcWrite(pins[1], 0);
            ledcWrite(pins[0], pwmDuty(motor.speed));
        }
    }
#endif
}

void outputsChanged() {
    applyOutputs();
    telemetryDirty = true;
}

void setupButtons() {
#if ASSISTIVE_LOCAL_BUTTONS
    for (const auto& binding : buttonBindings) {
        pinMode(binding.pin, INPUT_PULLUP);
    }
#endif
}

void pollButtons(uint32_t now) {
#if ASSISTIVE_LOCAL_BUTTONS
    int8_t pressed = -1;
    for (int8_t i = 0; i < 4; ++i) {
        if (digitalRead(buttonBindings[i].pin) == LOW) {
            pressed = i;
            break;
        }
    }

    if (pressed >= 0) {
        if (motion.emergencyLatched() || motion.exerciseActive()) {
            return;
        }
        if (pressed != activeButton || now - lastButtonRefresh >= buttonRefreshMs) {
            const auto& binding = buttonBindings[pressed];
            const bool isNewPress = (pressed != activeButton);
            if (isNewPress && activeButton >= 0 && buttonBindings[activeButton].motorIndex != binding.motorIndex) {
                motion.manual(buttonBindings[activeButton].motorIndex, Motor{}, now);
            }
            if (motion.manual(binding.motorIndex, Motor{binding.direction, 255}, now)) {
                activeButton = pressed;
                lastButtonRefresh = now;
                outputsChanged();
                if (isNewPress) {
                    Serial.printf("Button %d pressed\n", pressed + 1);
                }
            }
        }
    } else if (activeButton >= 0) {
        activeButton = -1;
        motion.stop();
        outputsChanged();
    }
#else
    (void)now;
#endif
}

void disconnectDevice() {
    linkState = LinkState::Disconnected;
    motion.stop();
    exerciseId = "";
    outputsChanged();
}

void closeTransport() {
    disconnectDevice();
    socket.disconnect();
}

bool startsWith(const uint8_t* payload, size_t length, const char* prefix) {
    const size_t prefixLength = strlen(prefix);
    return length >= prefixLength && memcmp(payload, prefix, prefixLength) == 0;
}

JsonObject eventBody(JsonDocument& event, const char* name) {
    JsonArray packet = event.to<JsonArray>();
    packet.add(name);
    return packet.add<JsonObject>();
}

bool publish(const JsonDocument& event) {
    if (linkState != LinkState::Joined) return false;
    String json;
    serializeJson(event, json);
    String frame(namespaceEvent);
    frame += json;
    if (socket.sendTXT(frame)) return true;
    closeTransport();
    return false;
}

const char* directionName(Direction direction) {
    if (direction == Direction::Forward) return "FORWARD";
    if (direction == Direction::Reverse) return "REVERSE";
    return "STOP";
}

const char* phaseName(Phase phase) {
    if (phase == Phase::Forward) return "FORWARD";
    if (phase == Phase::Reverse) return "REVERSE";
    if (phase == Phase::Rest) return "REST";
    return "STOP";
}

const char* stateName(Mode mode) {
    switch (mode) {
        case Mode::Manual: return "MANUAL";
        case Mode::Running:
        case Mode::Paused: return "EXERCISE";
        case Mode::EmergencyStop: return "EMERGENCY_STOP";
        default: return "READY";
    }
}

void sendConnected() {
    JsonDocument packet;
    JsonObject body = eventBody(packet, "device_connected");
    body["id"] = deviceId;
    body["name"] = hasPwm() ? "Assistive Frame (PWM bench)" : "Assistive Frame (dry run)";
    body["firmwareVersion"] = "1.0.0";
    body["hardwareModel"] = CONFIG_IDF_TARGET;
    body["protocolVersion"] = "1";
    body["rssi"] = WiFi.RSSI();
    JsonObject capabilities = body["capabilities"].to<JsonObject>();
    capabilities["motors"] = 2;
    capabilities["ota"] = false;
    capabilities["pwmOutput"] = hasPwm();
    capabilities["localButtons"] = static_cast<bool>(ASSISTIVE_LOCAL_BUTTONS);
    if (publish(packet)) Serial.printf("Joined /device and sent device_connected for %s\n", deviceId);
}

void sendHeartbeat() {
    JsonDocument packet;
    JsonObject body = eventBody(packet, "device_heartbeat");
    body["rssi"] = WiFi.RSSI();
    publish(packet);
}

void sendTelemetry() {
    JsonDocument packet;
    JsonObject body = eventBody(packet, "device_telemetry");
    body["state"] = stateName(motion.mode());
    if (motion.exerciseActive()) {
        body["governorState"] = motion.mode() == Mode::Paused ? "PAUSED" : "RUNNING";
    }
    body["phase"] = phaseName(motion.phase());
    body["cycle"] = motion.completedCycles() + (motion.exerciseActive() ? 1 : 0);
    body["totalCycles"] = motion.cycles();
    body["step"] = motion.step();
    if (exerciseId.length()) body["exerciseId"] = exerciseId;
    body["motor1Speed"] = motion.motor(0).speed;
    body["motor1Direction"] = directionName(motion.motor(0).direction);
    body["motor1Running"] = motion.motor(0).speed > 0;
    body["motor2Speed"] = motion.motor(1).speed;
    body["motor2Direction"] = directionName(motion.motor(1).direction);
    body["motor2Running"] = motion.motor(1).speed > 0;
    body["rssi"] = WiFi.RSSI();
    publish(packet);
}

void sendAck(const char* commandId, const char* rejection, bool ota = false) {
    JsonDocument packet;
    JsonObject body = eventBody(packet, ota ? "command_ack" : "device_ack");
    body["commandId"] = commandId;
    body["status"] = rejection ? "rejected" : "ack";
    if (rejection) body["message"] = rejection;
    publish(packet);
}

void reportLifecycle(const char* type) {
    JsonDocument packet;
    JsonObject body = eventBody(packet, "device_event");
    body["type"] = type;
    if (exerciseId.length()) {
        JsonObject data = body["data"].to<JsonObject>();
        data["exerciseId"] = exerciseId;
        data["cycles"] = motion.completedCycles();
    }
    publish(packet);
}

bool readMotor(JsonObjectConst body, Motor& motor) {
    const char* direction = body["direction"] | "";
    if (!strcmp(direction, "FORWARD")) motor.direction = Direction::Forward;
    else if (!strcmp(direction, "REVERSE")) motor.direction = Direction::Reverse;
    else if (strcmp(direction, "STOP")) return false;

    if (!body["speed"].is<int>()) return false;
    const int speed = body["speed"].as<int>();
    if (speed < 0 || speed > 255 || (motor.direction == Direction::Stop && speed != 0)) return false;
    motor.speed = speed;
    return true;
}

bool readStep(JsonObjectConst body, Step& step) {
    const char* phase = body["phase"] | "";
    if (!strcmp(phase, "FORWARD")) step.phase = Phase::Forward;
    else if (!strcmp(phase, "REVERSE")) step.phase = Phase::Reverse;
    else if (!strcmp(phase, "REST")) step.phase = Phase::Rest;
    else if (!strcmp(phase, "STOP")) step.phase = Phase::Stop;
    else return false;

    if (!readMotor(body, step.motor) || !body["durationMs"].is<uint32_t>()) return false;
    step.durationMs = body["durationMs"].as<uint32_t>();
    if (step.durationMs < 100 || step.durationMs > 600000) return false;
    if ((step.phase == Phase::Rest || step.phase == Phase::Stop) && step.motor.speed) return false;
    return !hasPwm() || !step.motor.speed || step.durationMs <= Motion::manualTimeoutMs;
}

const char* startExercise(JsonObjectConst body, uint32_t now) {
    const char* id = body["exerciseId"] | "";
    if (!*id || strlen(id) > 64 || !body["cycles"].is<uint16_t>()) return "Invalid exercise ID or cycles";
    JsonArrayConst plan = body["steps"].as<JsonArrayConst>();
    if (plan.size() == 0 || plan.size() > Motion::maxSteps) return "Invalid exercise steps";

    Step steps[Motion::maxSteps];
    uint8_t count = 0;
    for (JsonObjectConst row : plan) {
        if (!readStep(row, steps[count])) return "Invalid exercise step or PWM bench duration";
        ++count;
    }
    if (!motion.start(steps, count, body["cycles"].as<uint16_t>(), now)) return "Device is busy or cycles are out of range";
    exerciseId = id;
    return nullptr;
}

const char* manualCommand(JsonObjectConst body, uint32_t now) {
    Motor motor;
    if (!readMotor(body, motor)) return "Invalid direction or speed";
    if (!body["motor"].is<int>()) return "Motor must be 1 or 2";
    int index = body["motor"].as<int>();
    if (index < 1 || index > 2) return "Motor must be 1 or 2";
    return motion.manual(index - 1, motor, now) ? nullptr : "Exercise is active";
}

void dispatchCommand(const char* event, JsonObjectConst body) {
    const char* commandId = body["commandId"] | "";
    if (!*commandId) return;
    const uint32_t now = millis();
    const char* rejection = nullptr;
    const char* lifecycle = nullptr;
    bool clearExercise = false;

    if (!strcmp(event, "ota:start")) {
        sendAck(commandId, "OTA flashing is disabled on this firmware", true);
        return;
    }
    if (!strcmp(event, "emergency:stop")) {
        motion.emergencyStop();
        lifecycle = "EMERGENCY_STOP";
        clearExercise = true;
    } else if (!strcmp(event, "exercise:stop") || !strcmp(event, "motor:stop")) {
        if (motion.exerciseActive()) lifecycle = "EXERCISE_STOPPED";
        motion.stop();
        clearExercise = true;
    } else if (motion.emergencyLatched()) {
        rejection = "Emergency stop is latched until device reset";
    } else if (!strcmp(event, "motor:control")) {
        rejection = manualCommand(body, now);
    } else if (!strcmp(event, "exercise:start")) {
        rejection = startExercise(body, now);
        if (!rejection) lifecycle = "EXERCISE_STARTED";
    } else if (!strcmp(event, "exercise:pause")) {
        if (motion.pause(now)) lifecycle = "EXERCISE_PAUSED";
        else rejection = "No running exercise";
    } else if (!strcmp(event, "exercise:resume")) {
        if (motion.resume(now)) lifecycle = "EXERCISE_RESUMED";
        else rejection = "No paused exercise";
    } else {
        rejection = "Unsupported command";
    }

    if (!rejection) outputsChanged();
    sendAck(commandId, rejection);
    if (lifecycle) reportLifecycle(lifecycle);
    if (clearExercise) exerciseId = "";
}

void onSocketEvent(WStype_t type, uint8_t* payload, size_t length) {
    if (type == WStype_CONNECTED) {
        disconnectDevice();
        linkState = LinkState::WaitingForOpen;
        handshakeStartedAt = millis();
        // Seed the WebSocket heartbeat clock before its first timeout check.
        if (!socket.sendPing()) closeTransport();
        return;
    }
    if (type == WStype_DISCONNECTED || type == WStype_ERROR) {
        disconnectDevice();
        return;
    }
    if (type != WStype_TEXT || !length || length > maxMessageBytes) return;

    if (linkState == LinkState::WaitingForOpen && payload[0] == '0') {
        linkState = LinkState::Joining;
        if (!socket.sendTXT(namespaceConnect)) closeTransport();
    } else if (payload[0] == '1') {
        closeTransport();
    } else if (payload[0] == '2') {
        // Engine.IO v4 sends application ping frames from the server.
        payload[0] = '3';
        if (!socket.sendTXT(payload, length)) closeTransport();
    } else if (linkState == LinkState::Joining && startsWith(payload, length, namespaceConnect)) {
        linkState = LinkState::Joined;
        lastHeartbeat = millis();
        sendConnected();
    } else if (startsWith(payload, length, "41/device,") || startsWith(payload, length, "44/device,")) {
        Serial.println("Socket.IO /device disconnected or refused the join; reconnecting.");
        closeTransport();
    } else if (linkState == LinkState::Joined && startsWith(payload, length, namespaceEvent)) {
        constexpr size_t offset = sizeof(namespaceEvent) - 1;
        JsonDocument packet;
        if (deserializeJson(packet, payload + offset, length - offset, DeserializationOption::NestingLimit(6))) return;
        const char* event = packet[0] | "";
        JsonObjectConst body = packet[1].as<JsonObjectConst>();
        if (*event && !body.isNull()) dispatchCommand(event, body);
    }
}

} // namespace

void setup() {
    Serial.begin(115200);
    setupOutputs();
    setupButtons();
    const uint64_t chipId = ESP.getEfuseMac();
    snprintf(deviceId, sizeof(deviceId), "af-%012llx", static_cast<unsigned long long>(chipId & 0xffffffffffffULL));

    if (!strcmp(ASSISTIVE_SERVER_HOST, "SET_SERVER_IP")) {
        Serial.println("Set ASSISTIVE_SERVER_HOST to the backend's LAN address.");
        return;
    }
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
#ifdef ASSISTIVE_WOKWI
    WiFi.begin("Wokwi-GUEST", "", 6);
#else
    WiFiManager provisioning;
    provisioning.setConfigPortalTimeout(120);
    if (!provisioning.autoConnect("Assistive-Frame-Setup")) Serial.println("Wi-Fi unavailable. Reset to provision again.");
#endif

    socket.begin(ASSISTIVE_SERVER_HOST, serverPort, "/socket.io/?EIO=4&transport=websocket");
    socket.onEvent(onSocketEvent);
    socket.setReconnectInterval(1500);
    socket.enableHeartbeat(2000, 1000, 1);
    socketConfigured = true;
}

void loop() {
    pollButtons(millis());
    if (!socketConfigured) {
        delay(20);
        return;
    }
    if (WiFi.status() != WL_CONNECTED) {
        if (wifiWasConnected) closeTransport();
        wifiWasConnected = false;
        delay(5);
        return;
    }

    wifiWasConnected = true;
    const Tick tick = motion.update(millis());
    if (tick != Tick::Unchanged) outputsChanged();
    if (tick == Tick::Completed) {
        sendTelemetry();
        reportLifecycle("EXERCISE_COMPLETED");
        exerciseId = "";
        motion.stop();
    }

    socket.loop();
    const uint32_t now = millis();
    if ((linkState == LinkState::WaitingForOpen || linkState == LinkState::Joining) &&
        now - handshakeStartedAt >= handshakeTimeoutMs) {
        Serial.println("Socket.IO /device handshake timed out; reconnecting.");
        closeTransport();
    }
    if (linkState == LinkState::Joined && now - lastHeartbeat >= heartbeatPeriodMs) {
        lastHeartbeat = now;
        sendHeartbeat();
    }
    if (linkState == LinkState::Joined && (telemetryDirty || now - lastTelemetry >= telemetryPeriodMs)) {
        telemetryDirty = false;
        lastTelemetry = now;
        sendTelemetry();
    }
    delay(1);
}

