# ESP32 firmware

The [sketch](arduino.ino) joins the server's `/device` namespace on port 4000. It registers the board, acknowledges motor and exercise commands, and reports telemetry. Exercise steps use motor 1 because the server's exercise format has no motor selector. Manual commands can address either motor.

The default build simulates motor outputs. Manual commands expire after two seconds per motor. Connection loss clears pending motion, and emergency stop remains latched until device reset. The sketch rejects OTA flashing.

In Arduino IDE, install `esp32` **4.0.0** by Espressif Systems in Boards Manager. In Library Manager, install ArduinoJson **7.4.3**, WebSockets **2.7.2** by Links2004, and WiFiManager **2.0.17**. The classic ESP32 sketch also builds on `esp32` **3.3.7**.

## Upload with Arduino IDE

1. Open `arduino.ino` from the `arduino/` folder. Keep `Motion.h` in the same folder. Arduino IDE compiles the sketch and includes that header.
2. Replace `SET_SERVER_IP` in `ASSISTIVE_SERVER_HOST` with the server computer's LAN IP. Run `npm start` from the repository root to start the server on port 4000.
3. Select your exact ESP32 board and its USB serial port. For **ESP32C3 Dev Module** with core 4.0.0, use **Tools → Partition Scheme → No OTA (2MB APP/2MB SPIFFS)**. The configured sketch exceeds the default C3 app partition. Click **Verify**, then **Upload** with the default dry-run settings.
4. Open Serial Monitor at 115200 baud. If Wi-Fi needs provisioning, connect to `Assistive-Frame-Setup` and enter your Wi-Fi details in the setup portal. Once the sketch joins `/device`, check that **Assistive Frame (dry run)** appears on the dashboard.

## Compile without a board

In Arduino IDE select **ESP32 Dev Module** for a classic ESP32 or **ESP32C3 Dev Module** for a C3, then click **Verify**.

From the repository root with Arduino CLI and those dependencies installed:

```powershell
arduino-cli compile --fqbn esp32:esp32:esp32 arduino
arduino-cli compile --fqbn esp32:esp32:esp32c3:PartitionScheme=no_ota arduino
npm test
```

To use the installed Espressif 4.0.0 package and libraries on this Windows machine:

```powershell
$tools = Join-Path $env:LOCALAPPDATA 'assistive-frame-arduino'
& "$tools\cli\arduino-cli.exe" --config-file "$tools\core-4\arduino-cli.yaml" compile --fqbn esp32:esp32:esp32 arduino
```

`npm test` exercises the server with simulated devices. It does not run the Arduino binary. The host test runs the sketch's actual motion controller in a C++ program. From the repo root in a Linux or WSL shell:

```bash
g++ -std=c++17 arduino/tests/motion_test.cpp -o /tmp/assistive-motion-test
/tmp/assistive-motion-test
```

For a virtual board, use [Wokwi's ESP32 simulator](https://docs.wokwi.com/guides/esp32-wifi). Connecting to your local server requires Wokwi's paid private gateway. Copy `arduino.ino` into the virtual board's sketch, add `Motion.h` beside it, and add the ArduinoJson and WebSockets libraries. Define `ASSISTIVE_WOKWI` before the includes or in your build flags. This uses `Wokwi-GUEST` and connects to `host.wokwi.internal:4000`. Start the local server and look for **Assistive Frame (dry run)** on the dashboard.

## Later bench check

Use a trusted network. The server's device ID is identification.

The optional `ASSISTIVE_BENCH_PWM=1` build uses the original classic ESP32 L298N inputs at 5 kHz, 8-bit PWM.

| Motor | Forward PWM | Reverse PWM |
| --- | --- | --- |
| 1 | IN1 / GPIO 13 | IN2 / GPIO 12 |
| 2 | IN3 / GPIO 14 | IN4 / GPIO 27 |

### Local jog buttons

The archived 4-button local jog control is restored in [arduino.ino](arduino.ino) and enabled by default on classic ESP32 (`ASSISTIVE_LOCAL_BUTTONS=1`). It is disabled on ESP32-C3 and Wokwi builds because those targets lack GPIOs 25, 26, 32, and 33. Buttons are wired active-low using internal pull-ups (`INPUT_PULLUP`) and routed through `Motion` so emergency stop latches, active exercises, and dashboard telemetry stay consistent.

| Button | GPIO | Action |
| --- | --- | --- |
| 1 | 26 | Motor 1 Forward (255 PWM) |
| 2 | 25 | Motor 1 Reverse (255 PWM) |
| 3 | 33 | Motor 2 Forward (255 PWM) |
| 4 | 32 | Motor 2 Reverse (255 PWM) |

Use a logic analyzer or meter with the motor driver disconnected. The two-second software limit depends on the firmware loop running. A powered prototype requires a separately validated hardware cutoff.
