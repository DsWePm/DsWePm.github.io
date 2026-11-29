---
title: How the car switches between controllers
date: 2026-11-12
category: ai
parent: sac-autonomous-car
order: 4
tags: integration, ros, state-machine, hysteresis, testing, autonomous-driving
summary: How does the car tell when a row of cones has ended or merely gone out of view? That judgment determines when the double-sided, single-sided and parking controllers hand over.
---

In the [AI for Robotics course project](/projects/sac-autonomous-car), the car first follows two cone rows, yellow on the left and blue on the right, sometimes going around a board. Farther along, only one row remains. At the end the car reverses into a U-shaped bay on the right. PPO, another reinforcement learning controller, drives the double-sided sections. SAC with PID drives the single-sided section, and a dedicated module handles reverse parking.

Once the controllers were connected, the common question was what to do when the camera showed one row. The second row could have ended, or it could be hidden around the bend. My teammates developed the double-sided PPO and the parking module. I worked on the single-sided SAC and PID controller, built the first integrated system and helped align command units, clearance requirements and handover conditions when the road estimate drops out.

## One ROS node and one publisher

The controllers share a node, an independently running program in ROS. At each update it chooses a controller based on what the car sees. The selected command is converted to vehicle units once as needed, then sent to the car through a single publisher.

![Vehicle control node. The program selects a controller from the observed road conditions, converts its commands to the vehicle's units and sends them through a single output.](notes/chain-integration-switching/chain.svg)

The node steps on each LiDAR scan, roughly once every 0.1 s. PPO still updates when it has a new camera frame and holds its last command between frames. The triggering details are described below.

## Selecting a controller from the observed road

A rule based on distance from the start would need the length of each section in advance and would be tied to that layout. The integrated node selects the controller from sensor observations, so the same rules can operate on courses with different section lengths.

| Transition | Condition | Reason |
| --- | --- | --- |
| Double-sided → single-sided | Travel a cumulative 1 m with evidence that the other row is absent | The other row can leave the camera's view on a bend or while passing a board |
| Single-sided → double-sided | See both rows for 3 consecutive camera frames, with at least 2 cones from the current lane in each row | A few frames filter out a fleeting sighting and help prevent an abrupt steering change |
| Road → parking | Confirm the bay on 3 consecutive LiDAR scans, or lose the road for 1 s because there are no visible cones or no single-sided reference | The cone rows end at the bay |
| Parking → road | Before the bay is locked in, see cones from the current lane again in 3 consecutive frames | The temporary gap can occur mid-course |
| Fallback controller | On a confirmed clear road, the active controller has no valid command or the car has unintentionally stopped for longer than 3 s | The fallback has no LiDAR-based bypass capability, so it needs a clear path |

## Evidence and hysteresis

A bend can take the far row outside the camera's field of view, and an obstacle board can hide it. In both cases the camera sees one row while the road still has two.

The program offsets the visible row by the estimated lane width to predict where the other row would be. A frame supports a switch to the single-sided controller only when both conditions hold.

- At least 3 predicted points fall within the camera's field of view, within ±30° and between 0.5 m and 3 m away.
- There are no cones of the other colour near those points.

If the predicted points are outside the field of view, the frame is marked as inconclusive. We compared this check with using the single-sided flag from the shared observation directly, over 64 vehicle runs that excluded parking. The flag alone produced one false single-sided stretch of 11.3 m and several of 3 to 5 m. With the evidence check, the longest false stretch was 0.7 m.

The selector also uses hysteresis, meaning it has different thresholds for entering and leaving a state. Entering single-sided mode requires 1 m of accumulated evidence because inferring the absence of a row is uncertain. Returning to double-sided mode takes 3 consecutive frames because seeing both rows is direct evidence.

```text
distance = 0
consecutive_frames = 0
For each camera frame:
    If both rows are visible:
        distance = 0
        consecutive_frames = consecutive_frames + 1
    Else if the frame supports the absence of the other row:
        distance = distance + distance travelled since the previous frame
        consecutive_frames = 0
    Else, if the frame is inconclusive:
        Keep distance unchanged
        consecutive_frames = 0
If in double-sided mode and distance ≥ 1 m, switch to single-sided mode
If in single-sided mode and consecutive_frames ≥ 3, switch back to double-sided mode
```

The distance only accumulates while the evidence supports one row, stays where it is on inconclusive frames and resets when both rows appear. Parking has a provisional entry state as well. Before the bay is locked in, the return of lane cones for 3 consecutive frames can hand control back to road driving, including after a search aborts without finding a bay. Once the bay is locked in, parking continues. A bay longer than 2.2 m is rejected. Three consecutive camera frames with cones across the opening also reject it, since that puts the bay behind the cone row. In both cases the program discards the current bay map and starts building it again.

The next animation runs the selector on a scripted sequence of camera evidence and compares it with a selector that reacts to the latest frame. The evidence stream is illustrative. The 1 m and 3-frame thresholds are from the implementation.

![Illustration of switching hysteresis. The top strip shows scripted camera evidence. Green indicates two rows, orange indicates one row with evidence that the other is absent, and grey indicates an inconclusive frame. The middle plots show the distance accumulated with one row and the consecutive frames with two rows. The bottom strips show which controller was selected. The 1 m and 3-frame thresholds give 2 switches, compared with 14 when following only the latest frame.](notes/chain-integration-switching/switch.gif)

## Keeping the inactive road controller ready

PPO keeps computing in the background while SAC with PID drives the single-sided road. Using this hot standby keeps its cone filters, road memory and observations current. When PPO takes over again, it starts from the steering angle already applied, which avoids a jump. When the single-sided controller takes over, the PID, bypass, speed-cap and adapter states are reset.

The following extract shows part of the handover back to PPO.

```python
# PPO keeps its filters, memory and observations current while the single-sided policy drives.
...
elif self.stage == 'SINGLE' and self.double_frames >= self.DOUBLE_EVIDENCE_FRAMES:
    self.stage = 'DOUBLE_PPO'      # Switch back to double-sided control
    self.single_m = 0.0            # Clear the accumulated single-sided distance
    o = self.ppo.s
    self.ppo.applied = output[1] / (o['steer_sign'] * o['steering_scale'])   # Resume from current steering
    self.ppo.steer = max(-1.0, min(1.0, self.ppo.applied))
```

## Aligning units at the vehicle interface

Both road controllers can use the same 18 inputs, with different conversions from drive and steering to vehicle commands. The parking module uses LiDAR, wheel speed and yaw rate, and can issue reverse commands.

| Controller | Output | How it is used |
| --- | --- | --- |
| PPO | Commands in vehicle units, including the steering sign and ±1.0 range, speed control and braking | Use directly, bypassing the single-sided adapter |
| Single-sided, SAC with PID | Virtual drive and steering | Convert to throttle and servo commands with the vehicle adapter, flipping the steering sign once |
| Parking | Signed ESC output that can reverse the car | Start with zero steering and limit how quickly it changes for 0.5 s after takeover, matching the standalone vehicle test |

The node emits one set of commands. Both drive and steering start at zero when parking takes over. Road driving can resume before bay lock, and the parking module completes the manoeuvre after lock. The DONE and ABORT states keep the output at zero. Forward-road observation pauses during parking so reversing does not leave the next estimate using the old vehicle position.

The first integrated version combined a double-sided MPC controller, the single-sided SAC controller, parking and a fallback baseline. Model predictive control (MPC) uses a vehicle model to predict the effects of possible actions before choosing one. At first the controllers shared only their observation format. In a separate experiment, MPC took over when SAC had failed. There were 46 takeovers and only 67 completed tasks out of 430 simulations. Switching effectively also required agreeing on units, handling lost references consistently and checking clearance against the same vehicle envelope. The early bypass threshold of 0.33 m and the final check of 0.45 m could disagree about the same gap. The change is described in the [observation note](/projects/obs18-memory-and-safety).

## Deciding what triggers an update

The modules were originally tested on the car with different triggers. Integration gave the overall node a shared update cycle while preserving parts of each module's timing.

| Module | Standalone vehicle test | In the integrated system |
| --- | --- | --- |
| Double-sided PPO | Every new camera frame, about 10 Hz | The node runs on LiDAR scans. PPO still updates only on new camera frames and holds its command in between. A camera update can reach it about 0.1 s later than in standalone operation |
| Single-sided SAC with PID | Fixed 10 Hz timer | Runs on LiDAR scans, which were 0.100 s apart at the median. This was the only trigger change that had yet to be verified on the physical car |
| Parking | LiDAR scan | Runs on LiDAR scans, as in the vehicle test |

We used parking simulations to choose the shared LiDAR trigger. Each test condition used 30 random seeds, randomised parameters and a blind spot behind the car. The U-shaped duct bay had internal dimensions of 1.2 × 0.45 m. The bay made from thin white panels measured 1.6 × 0.40 m inside.

| Bay | LiDAR-triggered, as on the car | Timer with a worst-case 0.1 s LiDAR delay | Worst case with 10% dropped scans |
| --- | --- | --- | --- |
| Duct, 1.2 × 0.45 m | 29/30 with zero collisions | 25/30 with 2 collisions | 28/30 with zero collisions |
| White panels, 1.6 × 0.40 m | 11/30 with zero collisions | 7/30 with zero collisions | 10/30 with zero collisions |

The LiDAR trigger performed best for both bays and became the node's update trigger. The differences were modest and each result came from 30 seeds, so these figures were evidence for a design choice. The white-panel bay performed poorly in all configurations. Most failures there came from exceeding the allowed number of corrections.

## Checking the modules with open-loop replay

The startup parameter `integration_mode` can isolate individual modules.

| Value | Behaviour |
| --- | --- |
| `chain` | Full integration, using the fallback when eligible and running the complete parking manoeuvre by default |
| `single` | SAC with PID alone, with automatic parking and the fallback disabled |
| `double` | PPO alone, with no automatic handover to single-sided driving or parking |
| `parking` | Parking alone, searching for a bay from the first frame |
| `baseline` | Fallback controller alone, with its normal eligibility checks |

We tested the modules individually before connecting them. To check whether integration changed double-sided driving or parking, we replayed the saved sensor data through the integrated node and through the original vehicle-tested programs. Each receives the same recorded input every step, so their outputs can be compared directly.

- For double-sided PPO, the outputs matched exactly across 1,610 camera frames from five vehicle runs, with a maximum difference of 0.0.
- Parking also matched on all 3,340 LiDAR scans from 17 parking-only runs. Planning used fixed time slices so the result stayed independent of CPU speed.
- We retained a 150-frame bypass segment and a 284-frame reversing segment for regression checks.
- On the laptop, one update of the full node took about 3.4 ms, well under the nominal 100 ms cycle. The vehicle computer was roughly four times slower in the comparison. On the car, full updates took a median of 49 ms and a maximum of 131 ms.
- Code, fixed settings and network weights live in one node file. Deployment needs ROS dependencies and NumPy, with no training directory or model service.

Replay verifies output agreement on the same inputs. In closed-loop driving, the car's output changes what the sensors see next, so timing changes such as a different trigger can affect stability.

The on-car test sequence started with parking only, then double-sided driving only, then single-sided driving only. Next came a full run that held the outputs at zero when parking took over, followed by a full run with parking enabled. At each stage we changed only the policy configuration, then rebuilt and restarted before driving. Hardware settings stayed fixed during the runs.

## Making the active controller visible

The node publishes the active controller's number to the debug topic `debug1`.

| debug1 | Meaning |
| --- | --- |
| 0 | Stopped because the input or route is unsuitable |
| 1 | Double-sided PPO |
| 2 | Single-sided SAC with PID |
| 3 | Parking |
| 4 | Fallback controller |
| 5 | Parking done |
| 6 | Parking aborted |

Each transition also prints an INTEGRATION log entry with its reason and recent events. In Foxglove, `policy_fsm_state_value = 3` means the policy is computing. To identify the active controller, use `debug1`.

The fallback is a simple controller without LiDAR-based obstacle avoidance. It can take over on a confirmed clear road if the eligible controller produces an invalid action or the car unexpectedly sits still for 3 s. An unknown road, unavailable LiDAR, uncertain forward clearance, an obstacle in the lane or a locked parking bay makes it ineligible. The node logs why it declined to fall back.

## One complete vehicle run

On 2 November 2026, the team completed a start-to-parking run with Car 13. The phone footage and controller logs show when each handover took place.

- **0–23.0 s.** PPO drove 10.3 m between two cone rows, averaging 0.45 m/s. It used the full ±1.0 steering range through the bends.
- **21–23 s.** One row ended. Evidence for the single-sided section accumulated over 1 m and the selector switched at 23.0 s.
- **23.0–26.0 s.** The single-sided controller turned the car through the bend, changing its heading by about 100° with a peak yaw rate of about 1.4 rad/s.
- **26.0–26.9 s.** The shared observation lost the road and the car stopped. After roughly 1 s without a road reference, parking took over and began searching from that position.
- **63.8 s.** The car finished in the duct bay and reported DONE, 37 s after handover.

![Excerpt from the physical-car demonstration. The lower strip marks the handovers from the logs. Blue is double-sided PPO, pink is single-sided control and green is parking. The timing may differ from the footage by a second or two.](notes/chain-integration-switching/real-chain.gif)

This was one successful demonstration. Reliability would need repeated tests under matched conditions. In 3 of 64 logged runs, the car lost the cones for somewhere between 4 and 9 s mid-course. It stopped to check its surroundings and continued when the cones returned, as intended.

## Limitations

- Returning to the original road after a single-sided bypass is still unreliable. In another diagnostic log, candidate references were often only 0.2 to 0.4 m long. A cone of the other colour was sometimes added, with a deviation of about 0.85 m or more, and the start of the distant segment fell outside what the nearby segment could support. We added a rule requiring two anchor points to agree in position and direction across 3 different camera frames before switching references. Full raw LiDAR was unavailable for dynamic replay or collision validation of this change.
- In the 42 finished closed-loop simulation episodes, the car passed 3/3 single-sided bypass cases. Protection stopped all 3/3 forced-forward errors. The runs also included PPO timeouts and parking aborts, so the 42 finished episodes include failures.
- The reversing model uses estimates drawn from the logs. It still needs acceptance testing on the car.
- Forward-road observation pauses during parking. Driving again afterwards would require rebuilding that reference and handing control back.

## Summary

Use the current observations to select a controller. Require different evidence for entering and leaving each state, and keep the inactive controller's estimate up to date so it can resume from the current steering. Align command units, clearance and behaviour when the reference is lost, then send commands through one publisher. Test modules individually before integrating them, and use open-loop replay to check agreement with the vehicle-tested versions.

## References

- Schulman, J., Wolski, F., Dhariwal, P., Radford, A., Klimov, O. Proximal Policy Optimization Algorithms. arXiv:1707.06347, 2017.

## Related notes

- [The car's 18 inputs, short-term memory and safety checks](/projects/obs18-memory-and-safety)
- [PID and SAC for residual control on the car](/projects/sac-pid-asymmetric-actor-critic)
- [Calibrating the simulator and fine-tuning for the real car](/projects/sim2real-actuator-and-latency)
