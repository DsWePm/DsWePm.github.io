---
title: The car's 18 inputs, short-term memory and safety checks
date: 2026-11-12
category: ai
parent: sac-autonomous-car
order: 1
tags: observation, memory, safety, performance, autonomous-driving
summary: How does the car estimate the road from a single row of cones? When a board hides that row, how does it decide whether to keep moving? This note covers the 18 inputs, short-term road memory and clearance checks used on the car.
---

On the single-sided section of the [AI for Robotics course project](/projects/sac-autonomous-car), one row of cones tells the car where the road turns. Yellow marks the left boundary and blue marks the right. If a board hides the row, the current image alone can make the car stop too soon. Following an old estimate indefinitely can send it in the wrong direction on a bend.

The car and the simulator run the same code to turn detected cones into a short reference line. The program keeps a few nearby road points, each marked with the time the camera first saw it. That tells the controller how much usable road it has left.

## The 18 inputs to the controller

Every 0.1 seconds, the controller receives a fixed-length set of numbers called an observation. The controllers for two cone rows, road obstacles and single-sided sections all use this same format, so each position has a fixed meaning. We call it obs18. Its values are scaled to the range −1 to 1 or 0 to 1 for the neural network. Coordinates are relative to the car, with x pointing forward and y pointing left. The reference line is the estimated centre line the car tracks.

| Index | Input | Meaning |
| --- | --- | --- |
| 0 | Lateral error | How far the car is from the reference line, positive on the left |
| 1 | Heading error | Difference between the car's heading and the reference line |
| 2 | Target 1 m ahead | Lateral position of the point 1 m along the reference line |
| 3 | Curvature | How sharply the road turns over the next 1 m |
| 4 | Road width | Measured with both sides in view, assumed to be 0.8 m with one side visible |
| 5 | Length of supported road | How much of the reference line ahead is supported by observations, capped at 3 m |
| 6 | Age of the reference line | Time since the camera saw the oldest point on the line, capped at 0.8 s |
| 7 | Distance directly ahead | Distance to the closest LiDAR return within ±20° of the car's heading |
| 8, 9 | Clearance on the left and right | Space between the board and the road boundary after subtracting the 0.39 m car width |
| 10, 11, 12 | Distances to the left, right and rear | Nearest LiDAR return in each of those directions |
| 13 | Speed | Wheel-speed reading, given as a magnitude |
| 14 | Yaw rate | Rate at which the car rotates about its vertical axis |
| 15, 16 | Camera and LiDAR validity | 1 for usable data and 0 for unavailable data |
| 17 | Parking bay confirmed | 1 once the bay has been confirmed |

Each input has its own marker for missing data. A lateral error of −1 means unknown, while 0 means the car is on the centre line. For index 7, a measured distance is divided by 3 m. If the scan has returns in other directions but none directly ahead, the value is 1. If the scan is unavailable, it is −1. Whether the car can pass still depends on the route, the obstacle and the space the car body will occupy.

## Short-term memory when cones disappear

One camera frame can leave gaps in the route. Building a persistent map with SLAM would add computation and expose the system to problems such as drift or matching the wrong landmarks on a return visit. Here the memory only needs to cover the few seconds it takes to go around a board.

1. **Limit the number and age of points.** The car retains at most 24 points for up to 10 s. The program's default retention time is 0.8 s.
2. **Update points as the car moves.** At each step, convert the saved points into the new vehicle frame using motion estimated from wheel speed and yaw rate.
3. **Keep the original timestamps.** A point's age still starts when the camera saw it. Updating its coordinates leaves that time intact, so index 6 reflects the age of the reference line.
4. **Join only compatible geometry.** Gaps between neighbouring cone and road points are limited to 1.2 m, and folds or malformed offsets are rejected. A new segment joins the old one only when their directions differ by about 45° or less and their ends are within 0.35 m. The program leaves unsupported gaps and unseen extensions out of the line.
5. **Use a width assumption for one row.** Shift that row inward by half the preset 0.8 m road width. The resulting reference depends on the assumed width.
6. **Check wheel speed against the scene.** The wheel-speed sensor can briefly hold its previous reading after the car stops. If three matching cones of the same colour span at least 0.4 m across consecutive frames with consistent timing, their motion can rule out a reported displacement of 8 cm or more.

When a board blocks the view, the estimate gradually shortens and gets older. The supported length at index 5, the age at index 6 and the availability of the 1 m target at index 2 let the controller respond as its information runs out.

![Replay of a simulated bypass. Yellow dots are cones detected by the camera, red dots are LiDAR returns from the board and the black line is the route held in memory. The supported road gets shorter when the board hides the cones, and the 1 m target disappears first. The reference returns once the car steers out and sees the cones again.](notes/obs18-memory-and-safety/obs18-memory.gif)

## Decisions behind the observation format

1. **Build the reference line from detections.** This keeps cone detection and mapping outside the module and gives all controllers the same road estimate and interface. The earliest draft had 17 numbers before settling on 18.
2. **Keep only supported parts of the old route.** An earlier memory already handled missing cones during a bypass. We improved its geometry, joins and timestamps. Keeping the original acquisition times and rejecting unsupported joins were the most useful changes.
3. **Give the learner a stable cue for bends.** The PPO controller team found a simple forward target easier to learn from than jumps in estimated curvature. After comparing saved inputs and controlled simulations, we used the lateral position of the 1 m target alongside curvature over a supported 1 m window. The two positions in the vector changed meaning, so weights trained with the older format could not be reused directly.
4. **Keep uncertainty explicit.** Clearer turn information still leaves mistakes such as assigning a cone from a neighbouring lane to this one. The observation records uncertainty when the route is ambiguous.
5. **Check geometry and driving separately.** The S-shaped and L-shaped examples showed that a plausible or longer reference line can be geometrically wrong or impossible for the car to follow.

Replaying saved inputs through the two versions gave the following results during early simulation development.

| Check | Recorded result | Interpretation |
| --- | --- | --- |
| Replay the same inputs through both versions | 752 sequences and 58,343 frames. Of 40,691 frames with an independent reference, 804 went from wrong to correct, 2 became unknown and no new error exceeded 0.4 m | More usable targets in these replays |
| Two mirrored outside L-bends | Maximum reference error fell from 0.200 m to 0.0543 m | Improvement on a specific corner fault, measured in two examples |
| Tight L-bend with a fixed model predictive controller (MPC), which uses a model to predict the effect of possible actions | Both observers completed 0/20 runs. Contacts rose from 2 to 5 | The tight bend remained unsafe despite improvements to the reference |

Early near-agreement with simulated ground truth held only in the tested conditions. The counterexamples led us to check geometric accuracy, continuity, supported preview and safe driving as separate outcomes.

## Making the observer faster with identical outputs

The Python observation code runs every 0.1 s. The processor on the car was about four times slower than the laptop in a parking-module benchmark. The original laptop measurement of about 23.3 ms per update would take up most of the cycle at that ratio. We kept the calculation's outputs fixed and changed how it got there.

1. **Use a grid to find nearby points.** The old code tested every LiDAR point against every cone to check whether it was within 0.12 m. We placed cones in 0.25 m squares and look only in the point's own square and nearby squares. The exact distance check still uses the original threshold and every point is kept. A separate 0.5 m grid helps check for obstacles in the space the car will sweep through.
2. **Prepare shared information once.** Projecting points onto the reference line used to recalculate quantities such as squared segment lengths for every point. We now prepare one table of line segments for each scan.
3. **Cache fixed values.** A laser beam's angle is fixed, so its sine and cosine can be reused for the same beam count, start angle and angular step. The cache covers up to 2,048 beams. When the specifications change, the program can fall back to the original calculation.
4. **Copy mutable data, share immutable data.** Previously the program copied the entire set of detections and scan points each time. It still copies mutable lists and now shares small tuples that cannot change.

We replayed 1,240 saved sequences containing 143,953 frames through both versions. The complete observation and every point's acquisition timestamp matched frame by frame. Automated tests use those outputs for comparison. Timing limits on the car are checked with on-car measurements.

The repository benchmark was run on a Windows laptop, one update at a time, with 2,048 LiDAR beams. The 95th percentile is the time below which roughly 95% of the measurements fell.

| Version | Median | 95th percentile |
| --- | --- | --- |
| Before | About 23.3 ms | 24–26 ms |
| After | About 9.0–9.3 ms | 10.7–12 ms |

The observer was about 2.5 times faster in this benchmark. The vehicle still has to account for sensor delays, controller computation and the remaining checks. Frame-by-frame agreement verifies that the optimisation preserved the outputs. Geometric tests check their accuracy separately.

## Checks before commands reach the motor

The observer estimates the road and obstacles. The controller then chooses between the learned command and an explicit bypass, checks the speed and clearance, and converts the result into vehicle throttle and steering.

![The command path from observation to motor. Blue is the learned part, orange marks the bypass rule and speed cap, red marks checks that can stop the car, and grey marks interfaces and hardware.](notes/obs18-memory-and-safety/command-path.svg)

1. **PID with a learned correction.** The PID feedback controller reads obs18 and uses no integral term. The SAC network adjusts its command using the available headroom so each combined command stays between −1 and 1. The second note explains the mixer.
2. **Explicit bypass.** A board against the cone row can hide every cone behind it and make the normal reference unusable. When the wider gap has enough clearance, a rule shifts the estimated centre line to the middle of that gap and follows it at 0.35 m/s with a 0.8 m lookahead. After the board leaves the LiDAR view, odometry tracks its position. The learned controller takes over again once the rear has cleared the board and obs18 is valid.
3. **Speed cap.** The drive command is capped at the value associated with a target of 0.8 m/s. The car's measured speed can differ from that target.
4. **Swept-path check.** The final check follows the reference line to see what space the car would occupy. The front extends 0.37 m, the rear 0.27 m and the half-width is 0.195 m. With a 0.39 m body and 0.03 m on each side, the passage must be 0.45 m wide. If the chosen side runs out of clearance, the car stops there. When the reference disappears during a bypass, it can proceed at 0.35 m/s for up to 3 s and 1.5 m if there is recent evidence of the bypass, the LiDAR scan is fresh and non-empty, and each update takes at most 0.12 s.
5. **Command conversion and a braking lock.** The vehicle adapter converts virtual drive and steering into throttle and servo commands. It flips the steering sign once. Near a stop it blocks a negative command that could send the car into reverse.

![Simulated bypass on a bend, shown at twice speed. Boxes show the area the car would sweep through on its original path. A box turns red where that path intersects the board. The bypass rule moves the car through the wider gap along the orange line. The plots below show speed, drive and steering, with orange shading while the rule is in control.](notes/obs18-memory-and-safety/safe-layer.gif)

## Stops in the vehicle logs

We picked four moments from two diagnostic runs totalling 360 logged rows. Throttle was zero at each moment, with different explanations.

| Time | Logged observation | Why it mattered |
| --- | --- | --- |
| 9.62 s | There was 0.93 m of reference line ahead | Part of the road was usable, but the target 1 m ahead was unknown |
| 12.62 s | Supported length was 0, although the camera still saw distant cones | The cone detections did not connect to the road near the car. The 3 s allowance for continuing after losing the reference expired before the road could be recovered |
| 4.73 s | Virtual drive request u = 0.00114, below 0.005 | The adapter converted the small request to zero throttle, as described in the third note |
| 8.92 s | The reference was 2.85 m long and swept clearance was only about 0.025 m | The reference was available, but the final clearance check stopped the car |

In the last case the bypass rule later requested a stop of its own. Removing the final check alone would still leave that stop in place.

## Conflicting clearance checks and simulation results

The early bypass rule accepted a gap of 0.33 m, while the final swept-path check required 0.45 m. In between, one part of the controller would find a way through and the other would stop the car. We gave both checks the same envelope, using the existing 0.39 m body width with 0.03 m of margin on each side, 0.37 m ahead of the reference point and 0.27 m behind.

With the earlier 0.33 m requirement, the single-sided controller succeeded in 111 of 139 simulation cases. It completed 12/13 clear roads and 89/112 passable obstacle cases, and stopped correctly in 10/14 blocked cases. The other outcomes were 10 departures, 17 stalls and 1 reverse. There were zero collisions across the 139 cases. Final vehicle integration used the 0.45 m requirement.

## Limitations

- To decide whether the car can turn through a gap, check the swept area, camera occlusion and steering limits alongside the static width.
- A single cone row gives a width assumption. Changing that assumption shifts both the reference line and the estimated clearance.
- Short-term memory covers brief occlusion. Folds in the road, a nearby cone row and delayed or held wheel-speed readings can still cause errors. Unsupported parts of the route remain unknown.
- Further checks need synchronised raw LiDAR scans, cone frames and independent pose measurements beyond what these logs contain.

## Summary

Keep road memory bounded and preserve the original timestamps. Reserve explicit values for missing observations. Use identical replay outputs to verify a computational change, and use geometric checks to establish accuracy. Apply the same vehicle dimensions and margins throughout the bypass and stopping checks so they agree on whether there is room to pass.

## Related notes

- [PID and SAC for residual control on the car](/projects/sac-pid-asymmetric-actor-critic)
- [Calibrating the simulator and fine-tuning for the real car](/projects/sim2real-actuator-and-latency)
- [How the car switches between controllers](/projects/chain-integration-switching)
