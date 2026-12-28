#include "../Motion.h"

#include <cassert>
#include <iostream>

using namespace frame;

int main() {
    Motion motion;
    const Step steps[] = {
        {Phase::Forward, {Direction::Forward, 120}, 300},
        {Phase::Rest, {}, 100},
        {Phase::Reverse, {Direction::Reverse, 80}, 200},
    };

    assert(motion.manual(0, {Direction::Forward, 100}, 0));
    assert(motion.manual(1, {Direction::Reverse, 70}, 500));
    assert(!motion.start(steps, 3, 2, 600));
    assert(motion.update(1999) == Tick::Unchanged);
    assert(motion.update(2000) == Tick::Advanced);
    assert(motion.motor(0).speed == 0 && motion.motor(1).speed == 70);
    assert(motion.update(2500) == Tick::Advanced && motion.mode() == Mode::Ready);

    assert(!motion.start(steps, 3, 0, 3000));
    assert(motion.start(steps, 3, 2, 3000));
    assert(motion.motor(0).speed == 120 && motion.motor(1).speed == 0);
    assert(!motion.manual(1, {Direction::Forward, 100}, 3100));
    assert(motion.pause(3100) && motion.motor(0).speed == 0);
    assert(motion.update(9000) == Tick::Unchanged && motion.step() == 0);
    assert(motion.resume(9000));
    assert(motion.update(9199) == Tick::Unchanged);
    assert(motion.update(9200) == Tick::Advanced && motion.phase() == Phase::Rest);
    assert(motion.update(9300) == Tick::Advanced && motion.motor(0).direction == Direction::Reverse);
    assert(motion.update(9500) == Tick::Advanced && motion.completedCycles() == 1);
    assert(motion.update(9800) == Tick::Advanced);
    assert(motion.update(9900) == Tick::Advanced);
    assert(motion.update(10100) == Tick::Completed && motion.completedCycles() == 2);
    assert(motion.mode() == Mode::Ready && motion.motor(0).speed == 0);

    assert(motion.start(steps, 3, 1, UINT32_MAX - 149));
    assert(motion.update(149) == Tick::Unchanged);
    assert(motion.update(150) == Tick::Advanced);
    motion.stop();
    assert(!motion.resume(200) && motion.motor(0).speed == 0);

    assert(motion.manual(0, {Direction::Forward, 100}, 300));
    motion.emergencyStop();
    motion.stop(); // Wi-Fi/Socket.IO loss and reconnect use this same stop.
    assert(motion.emergencyLatched() && motion.motor(0).speed == 0 && motion.motor(1).speed == 0);
    assert(!motion.start(steps, 3, 1, 400));
    assert(!motion.manual(0, {Direction::Forward, 100}, 400));
    std::cout << "PASS: manual expiry, exercise timing, pause/resume, disconnect stop, and emergency latch\n";
}
