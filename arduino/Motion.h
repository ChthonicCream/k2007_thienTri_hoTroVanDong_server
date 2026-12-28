#pragma once

#include <stdint.h>

namespace frame {

enum class Direction { Stop, Forward, Reverse };
enum class Phase { Stop, Forward, Reverse, Rest };
enum class Mode { Ready, Manual, Running, Paused, EmergencyStop };
enum class Tick { Unchanged, Advanced, Completed };

struct Motor {
    Direction direction = Direction::Stop;
    uint8_t speed = 0;
};

struct Step {
    Phase phase;
    Motor motor;
    uint32_t durationMs;
};

class Motion {
public:
    static constexpr uint8_t maxSteps = 64;
    static constexpr uint16_t maxCycles = 999;
    static constexpr uint32_t manualTimeoutMs = 2000;

    Mode mode() const { return mode_; }
    const Motor& motor(uint8_t index) const { return motors_[index]; }
    int step() const { return exerciseActive() ? step_ : -1; }
    Phase phase() const { return exerciseActive() ? steps_[step_].phase : Phase::Stop; }
    uint16_t cycles() const { return cycles_; }
    uint16_t completedCycles() const { return completedCycles_; }
    bool exerciseActive() const { return mode_ == Mode::Running || mode_ == Mode::Paused; }
    bool emergencyLatched() const { return mode_ == Mode::EmergencyStop; }

    bool manual(uint8_t index, Motor output, uint32_t now) {
        if (index >= 2 || exerciseActive() || emergencyLatched()) return false;
        motors_[index] = output.speed ? output : Motor{};
        manualSince_[index] = now;
        cycles_ = completedCycles_ = 0;
        mode_ = (motors_[0].speed || motors_[1].speed) ? Mode::Manual : Mode::Ready;
        return true;
    }

    bool start(const Step* steps, uint8_t count, uint16_t cycles, uint32_t now) {
        if (mode_ != Mode::Ready || !count || count > maxSteps || !cycles || cycles > maxCycles) return false;
        for (uint8_t i = 0; i < count; ++i) steps_[i] = steps[i];
        count_ = count;
        cycles_ = cycles;
        completedCycles_ = 0;
        step_ = 0;
        mode_ = Mode::Running;
        beginStep(now);
        return true;
    }

    bool pause(uint32_t now) {
        if (mode_ != Mode::Running) return false;
        const uint32_t elapsed = now - startedAt_;
        remaining_ = elapsed < remaining_ ? remaining_ - elapsed : 0;
        mode_ = Mode::Paused;
        clearMotors();
        return true;
    }

    bool resume(uint32_t now) {
        if (mode_ != Mode::Paused) return false;
        mode_ = Mode::Running;
        startedAt_ = now;
        if (remaining_) motors_[0] = steps_[step_].motor;
        return true;
    }

    void stop() {
        clearMotors();
        if (!emergencyLatched()) mode_ = Mode::Ready;
        cycles_ = completedCycles_ = 0;
    }

    void emergencyStop() {
        stop();
        mode_ = Mode::EmergencyStop;
    }

    Tick update(uint32_t now) {
        if (mode_ == Mode::Manual) {
            bool expired = false;
            for (uint8_t i = 0; i < 2; ++i) {
                if (motors_[i].speed && now - manualSince_[i] >= manualTimeoutMs) {
                    motors_[i] = {};
                    expired = true;
                }
            }
            if (!motors_[0].speed && !motors_[1].speed) mode_ = Mode::Ready;
            return expired ? Tick::Advanced : Tick::Unchanged;
        }
        if (mode_ != Mode::Running || now - startedAt_ < remaining_) return Tick::Unchanged;
        if (++step_ == count_) {
            step_ = 0;
            if (++completedCycles_ == cycles_) {
                clearMotors();
                mode_ = Mode::Ready;
                return Tick::Completed;
            }
        }
        beginStep(now);
        return Tick::Advanced;
    }

private:
    void beginStep(uint32_t now) {
        startedAt_ = now;
        remaining_ = steps_[step_].durationMs;
        // The current server sends no exercise motor selector.
        motors_[0] = steps_[step_].motor;
    }

    void clearMotors() {
        motors_[0] = {};
        motors_[1] = {};
    }

    Step steps_[maxSteps]{};
    Motor motors_[2]{};
    Mode mode_ = Mode::Ready;
    uint8_t count_ = 0;
    uint8_t step_ = 0;
    uint16_t cycles_ = 0;
    uint16_t completedCycles_ = 0;
    uint32_t startedAt_ = 0;
    uint32_t remaining_ = 0;
    uint32_t manualSince_[2]{};
};

} // namespace frame
