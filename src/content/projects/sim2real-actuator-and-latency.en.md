---
title: Calibrating the simulator and fine-tuning for the real car
date: 2026-11-12
category: ai
parent: sac-autonomous-car
order: 3
tags: sim2real, domain-randomization, fine-tuning, latency, actuator
summary: The car could drive in simulation but struggled to start on the track, and sustained braking could make it reverse. We measured throttle and sensor behaviour, added those effects to the simulator and continued training the single-sided controller.
---

In the [AI for Robotics course project](/projects/sac-autonomous-car), a throttle command of 0.30 could move the simulated car forward slowly. The same command could not get the real car moving from rest. The electronic speed controller (ESC), which converts throttle requests into motor output, has a low-throttle region where the output cannot move the car. Continuing to send a brake command after a stop can also cause the car to reverse. The original simulator underestimated how much these differences matter around obstacles.

To make the single-sided controller work on the car, I added its throttle response, sensor mounting geometry and data delays to the simulator and continued training there. The calibration record identifies which parameters were measured and which had to be estimated from logs.

## Measure the car before modelling it

The original simulator assumed a linear throttle response, with more throttle producing more thrust. We recorded three things about the real car.

- **Dead zone.** From a standstill, 0.30 did not move the car and 0.35 got it started. Once moving, it needed less throttle to keep going.
- **Steady speed.** The table pairs throttle with speed once the car had settled and drive force balanced resistance. Higher settings were excluded because the speed had yet to settle.
- **Steering.** At full lock the angle averaged about 0.476 rad, with 0.463 on the left and 0.489 on the right. Virtual steering is multiplied by 1.65 and clipped to ±1.

| Throttle c | 0.30 | 0.32 | 0.34 | 0.36 | 0.38 | 0.40 | 0.42 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Steady speed (m/s) | 0.27 | 0.56 | 0.67 | 0.86 | 0.99 | 1.08 | 1.16 |

At steady speed, drive force balances resistance. If drive force is proportional to throttle and drag increases with speed, we can approximate the relationship by making squared speed a linear function of throttle. Dividing by 10 puts the quantities on a similar scale, so the model is v² / 10 = g · c + b, with throttle c and fitted constants g and b. Least squares on the seven measurements gives g = 1.0812 and b = −0.3169, with a maximum speed error of about 0.04 m/s. Setting v = 0 gives a zero-speed intercept of c₀ = −b / g = 0.2931. The seven figures come from the reported measurements. The original measurement records were unavailable.

![Panel a shows steady-state measurements in blue and the fitted line in orange, with a dashed line at the zero-speed intercept of 0.293. Panel b shows the vehicle adapter converting virtual drive u into ESC throttle c. It outputs zero for u up to 0.005, with a startup floor rising from 0.34 to 0.40 over the time t spent starting. Panel c shows the motor model converting c into effective thrust. Blue is the curve at 0.5 m/s and orange is the curve from rest. Dashed lines show the sustaining and startup thresholds. The figure shows sample parameter draws and the ranges they come from.](notes/sim2real-actuator-and-latency/actuator.gif)

The measurements determine the gain g and the zero-speed intercept c₀. Two quantities contribute to that intercept, the throttle threshold s for sustaining motion and rolling resistance r, according to c₀ = s + r / g. The table only constrains their combination. We assumed r = 0.03, which gives s = 0.2653. The startup threshold of 0.335 was specified separately. The calibration file records the source and validation status of each value and requires any refit to be documented.

## The vehicle adapter and motor model

On the car, the adapter turns the controller's drive request into an ESC throttle command. In simulation, the motor model takes throttle as input and calculates thrust.

The adapter inverts the fitted relationship. For a virtual request u, it sets throttle to the sustaining threshold plus (u + rolling resistance) divided by the gain. A request up to 0.005 produces zero throttle. Below 0.12 m/s, the throttle must also reach a startup floor of min(0.40, 0.34 + 0.06 t), where t is how long the low-speed forward request has lasted. It takes more throttle to start a stationary car.

```python
# Illustration of how a forward request is converted
if u <= 0.005:
    throttle = 0.0
else:
    throttle = min(1.0, hold + (u + rolling) / gain)
    if speed < 0.12:
        throttle = max(throttle, min(0.40, 0.34 + 0.06 * t_since_start))
servo = clip(1.65 * steering, -1.0, 1.0)
```

The simulated motor maps throttle back to thrust. A stationary car needs enough throttle to start. A moving car slows below the sustaining threshold and gains thrust above it.

```python
if v < .03 and c < start:  return 0.                       # Static friction prevents startup
if c < hold:               return -min(drag_cap, drag_k*v) # Below the sustaining threshold
return gain * (c - hold)                                   # Forward thrust
```

## Sampling a range of vehicle parameters

These values were estimated for Car 13. Battery charge and the floor can change how much throttle the car needs to start. In training, each simulated run draws a new set of parameters from the specified ranges so the controller experiences this variation. This is called domain randomisation.

| Parameter | Meaning | Sampling range |
| --- | --- | --- |
| Drive gain | Thrust increase for each increment of throttle beyond the sustaining threshold | 0.95–1.21 |
| Sustaining threshold | Minimum throttle needed to keep a moving car going | 0.245–0.285 |
| Startup threshold | Minimum throttle needed to move the car from rest | 0.33–0.40 |
| Full-lock steering angle | Wheel angle at full steering lock | 0.44–0.51 rad |
| Steering offset | Steering error at the centre setting | −0.02 to 0.02 rad |
| Drag coefficient | How strongly the car slows below the sustaining threshold | 1.5–2.5 |

The ranges describe the uncertainty in this calibration. A different car, battery or surface can fall outside them and may require fresh measurements.

## Modelling sensor delay, mounting and signal direction

We also added several behaviours seen on the car to the simulator.

| Feature | On the car | In simulation |
| --- | --- | --- |
| Camera delay | Frames arrive late, with a median of about 0.206 s | Sample 1, 2 or 3 steps per episode with probabilities of 25%, 50% and 25%. A step is 0.1 s |
| LiDAR delay | Scans arrive sooner than camera frames | Sample 0, 1 or 2 steps with probabilities of 25%, 50% and 25% |
| Wheel-speed delay | Readings come from an encoder | Sample 0 or 1 step, each with a 50% probability |
| Camera position | 0.10 m behind the centre of gravity | Use this position for observations and for casting rays to check which cones a board hides |
| LiDAR position | 0.20 m ahead of the centre of gravity | Use the same offset when transforming points into vehicle coordinates |
| Wheel-speed sign | The encoder gives speed as a magnitude | Pass the absolute value to the observer, so a reading can come from forward or reverse motion |
| ESC reverse behaviour | A sustained negative request after a stop can make the car reverse | Remove the original simulation interlock for changing from forward to reverse and score reverse as unsafe |

Delay determines how far back in time the controller is looking. The sensor's position determines what a board can hide. Unsigned speed limits what the observer can infer as the car stops or reverses. Training needed to expose the controller to all three effects.

```python
CAMERA_DELAY_STEPS = ((1, .25), (2, .5), (3, .25))   # (delay in steps, probability)
LIDAR_DELAY_STEPS  = ((0, .25), (1, .5), (2, .25))
WHEEL_DELAY_STEPS  = ((0, .5), (1, .5))
...
# Deliver an older frame with its original capture time and age.
cones, stamp, t = self.camera_frames[max(0, len(self.camera_frames) - 1 - self.camera_delay)]
```

![Simulation replay. Open circles are cones in the latest frame and filled dots are the positions the program receives at that moment. A line connects the two positions of each cone. In this episode the camera was delayed by 0.3 s and LiDAR by 0.1 s. Wheel speed had no added delay.](notes/sim2real-actuator-and-latency/delay.gif)

Each episode draws delays from a sequence derived from its seed, so the same checkpoint can replay the same episode for debugging. Frames also carry their actual acquisition times and ages into the observer. That lets the simulator and the car use the same code and input format for updating remembered road points as the vehicle moves.

## Handling dropped frames

This training run modelled late data. If the camera drops a frame on the car, the observer briefly keeps using the road it last saw. If the saved points become too old or the LiDAR data no longer supports a bypass, the preset rules require the car to slow down or stop.

## Fine-tuning the existing model

V5 had trained in the older simulator and already run on the car. To train V6, we made these changes.

- Start from the V5 Actor and its final Critics, including their target networks.
- Reset the optimiser, entropy temperature and replay buffer. Collect 5,000 warm-up steps and update only the Critics for the first 20,000 updates so they can adapt to the new sensor and ESC behaviour.
- Set the Actor's learning rate to 1e-5, one tenth of the Critic's rate.
- Keep behaviour cloning, using the new teacher's knowledge of the exact occlusion geometry to label the desired commands.

Both models were evaluated on the same 57 development episodes in the new simulator. V5 succeeded in 28/57 and reversed in 11 episodes. The older simulator had not reproduced that reverse behaviour. After fine-tuning for 600k steps, the retained Actor reached 36/57 and reversed in one episode. V5's earlier result of 55/58 belongs to the old simulator under different conditions.

## On the car

![Cropped phone footage of the physical car driving along a single cone row and going past a board close to the cones.](notes/sim2real-actuator-and-latency/real-board.gif)

This clip shows the car passing a board on the single-sided section. The team also recorded a full run from the double-sided section to reverse parking at the finish. Repeated tests on the same layouts and obstacle placements would show where the controller can reliably repeat the pass. The handovers are described in the [integration note](/projects/chain-integration-switching).

## Limitations

- Unsigned, delayed wheel speed makes the transition between stopping and reversing hard to pinpoint. Reverse motion, steering response between the endpoints and braking still need separate calibration before making broader claims about physical safety.
- The calibration describes this vehicle. A different car or battery calls for at least a fresh steady-speed measurement.
- There was one training seed, and development cases were reused. There was no independent holdout or training across multiple seeds.
- Rolling resistance, the sustaining threshold and several constants in the reverse parking model are estimates based on the logs. The calibration records them as assumptions.

## Summary

Measure the vehicle first and record the source of measurements and assumptions. Draw fresh parameters from a plausible range each episode. Give the simulator the same latency, sensor geometry, signal conventions and timestamp handling as the car. During fine-tuning, adapt the Critics first, make small updates and compare models within the same simulator.

## References

- Tobin, J., Fong, R., Ray, A., Schneider, J., Zaremba, W., Abbeel, P. Domain Randomization for Transferring Deep Neural Networks from Simulation to the Real World. IROS 2017.

## Related notes

- [The car's 18 inputs, short-term memory and safety checks](/projects/obs18-memory-and-safety)
- [PID and SAC for residual control on the car](/projects/sac-pid-asymmetric-actor-critic)
- [How the car switches between controllers](/projects/chain-integration-switching)
