---
title: PID and SAC for residual control on the car
date: 2026-11-12
category: ai
parent: sac-autonomous-car
order: 2
tags: sac, pid, actor-critic, imitation-learning, latency, training
summary: PID gives the car basic road following and SAC learns how to adjust its commands. This note covers how the model was trained and selected, how it runs on the car and why the camera data can arrive late.
---

On the single-sided section of the [AI for Robotics course project](/projects/sac-autonomous-car), PID adjusts steering and speed to follow the road estimated from the cones. If a board lies on that line, following it can cause a collision. I used the PID command as a starting point and trained a network to learn when to slow down and when to steer differently. The system independently checks whether the car has room to pass.

PID is a feedback control method that adjusts a command from the current error, accumulated error and rate of change. This implementation leaves the integral term at zero. Soft Actor-Critic (SAC) is a reinforcement learning algorithm. The Actor produces an action from the observation. The Critic estimates the value of that action at the observed state and guides the Actor's updates.

## PID provides the baseline and SAC learns the adjustment

Adding a learned adjustment to the output of an existing controller is called residual learning. Here PID provides the baseline and SAC learns the residual. PID reads obs18, the 18 inputs described in the first note, and keeps no integral history. The drive command combines a feed-forward term with a proportional speed term. Its target depends on the length of supported road and the sharpness of the bend. The steering command uses lateral error, heading error, yaw damping and a preview target 1 m ahead. When the reference is invalid, PID brakes and centres the steering.

With the integral gain at zero, obs18 determines the PID output without any accumulated error to keep track of. The full system still has rules and memory whose state is only partially represented by obs18. The observation therefore leaves some of the information needed for decisions implicit, and training has no convergence guarantee here.

Both the network's adjustment a and the PID command p are in the range −1 to 1. The adjustment is scaled by the available room in its direction. For a ≥ 0, the room is 1 − p. For a < 0, it is 1 + p. Add the scaled adjustment to p to get the command. As a varies from −1 to +1, the command can cover the same range for any p. With a = 0, the command is p.

```python
correction = np.clip(scale * residual, -1., 1.)               # Bound the network's adjustment
room = np.where(correction >= 0, 1. - base, 1. + base)         # Use the headroom on the chosen side
command = np.clip(base + room * correction, -1., 1.)          # Combine PID and residual
```

![Mixing rule. The command is p plus the available headroom multiplied by a. Panels a and b show mixing for drive and steering. Grey lines show other values of p, the thick orange line shows the current p, and the dot marks the current adjustment and command. Panels c and d show a simulated bypass. Grey is the PID command, light blue is the learned adjustment and dark blue is the combined command. The bypass rule takes over in the orange intervals. The formula and the logged commands had a maximum difference of zero in the step-by-step comparison.](notes/sac-pid-asymmetric-actor-critic/mixer.gif)

At the start of training the network's adjustment is close to zero, so PID can already drive the car along a visible road. The mixed command stays within −1 to 1 as the network makes larger adjustments. If the reference disappears, the car falls back to predefined actions such as stopping. SAC learns adjustments from samples with a valid reference. Samples with an invalid reference can still contribute through behaviour cloning from the teacher.

During training the Critic evaluates the mixed and checked virtual request, before conversion to physical throttle. We implemented the PID, mixer and command conversion in PyTorch so gradients could pass back through the computation to the network. The Critic can therefore score the resulting vehicle request in the units in which the controller makes it.

## A small Actor on the car and larger Critics for training

The Actor runs on the vehicle. The Critics and the teacher are needed only during training. The teacher can see the exact geometry of the road and boards, and supplies an example command for the Actor to learn from. In the literature, asymmetric Actor-Critic often refers to a Critic that sees extra information. Here the asymmetry is in model size and where the networks run. The Critic still sees the 18 observations plus the command, and the teacher's extra information enters training through its command labels.

| Component | Architecture | Parameters | Where it is used |
| --- | --- | --- | --- |
| Actor | 18 → 256 → 256 → 2 | 71,170 | Training and deployment |
| Exploration standard-deviation head | Shares the Actor's hidden layers | Few additional parameters | Training only, to sample actions. The car uses the mean |
| Two Critics | 20 → 512 → 512 → 1 | 273,921 each | Training only |
| Teacher | Uses the true road and obstacle geometry | Not applicable | Training only, to provide command labels |

The Actor takes 18 inputs and outputs the drive and steering adjustments. Each Critic takes the same 18 observations plus the two commands. SAC uses the lower estimate from its two independent Critics to reduce overestimation. The name FT512 refers to the Critic's width of 512.

The on-car network is stored as six arrays containing the weights and biases of three layers. Its forward pass is written in NumPy and needs neither PyTorch, a GPU nor a separate loader. A larger Critic increases training cost without adding work on the car. The teacher's geometry is used to make labels, and the Actor sees the same 18 input values in training and on the vehicle.

![Training and deployment. The training machine runs the simulator, GPU replay buffer, teacher, two Critics and Actor. The car loads six arrays from actor_mean.npz and runs NumPy mean inference before the PID mixer, rules and checks. Teacher labels enter the Actor's training through the behaviour-cloning loss. Each Critic has about four times the Actor's parameter count, 273,921 versus 71,170.](notes/sac-pid-asymmetric-actor-critic/asymmetric.svg)

A Critic of width 512 scored 55/58 on one development set. A width-1024 Critic with a normalisation layer scored 53/58. The smaller model also had better safety results on that set. The comparison involved different model starting points and normalisation schemes, so it only measures those two configurations.

## Latency on the car

Inference time is how long the network takes to produce an output once it has the input. The age of the data measures the time between the sensor recording that input and the controller using it.

Inference was measured on the car with drive disabled and sensor services active. The 99th percentile marks the time at or below which about 99% of the samples fell.

| Measurement | Result | Notes |
| --- | --- | --- |
| Actor alone | 99th percentile of 1.529 ms | One continuous record of 901 calls |
| PID and Actor | 99th percentile of 3.560 ms | Same record |
| Networks of width 64, 128 and 256 | 99th percentiles of 1–3.4 ms | The 128- and 256-wide networks used random weights for a compute benchmark |
| One update of the integrated system | Median of 49 ms, maximum of 131 ms | Response deadline of 0.5 s and nominal control period of 0.1 s |

We also measured 20,000 calls on a laptop using the final weights and real observations.

| Path on a single thread in Windows | Median | 99th percentile |
| --- | --- | --- |
| NumPy Actor | 21 µs | 34 µs |
| Actor, PID, mixing, speed cap and conversion | 107 µs | 256 µs |
| The same Actor in PyTorch on the CPU | 56 µs | 117 µs |

![Inference latency on a logarithmic scale. Dark blue shows the NumPy Actor and command path on the laptop, light blue shows the same network on the laptop CPU in PyTorch, and orange shows the on-car measurements. Dashed lines mark the 100 ms control period and the 0.5 s response deadline. The inference times are roughly two to four orders of magnitude below those budgets.](notes/sac-pid-asymmetric-actor-critic/latency.gif)

Inference ran in microseconds to milliseconds, well within a 100 ms control period. A small NumPy network made deployment easier to inspect and package.

In two vehicle diagnostic logs with a total of 360 rows, the median age of the camera data when used was 264 ms, and the LiDAR data was 153 ms old. Overall policy computation took a median of 50 ms and a maximum of 62.7 ms. The median update period was 100.2 ms. The car had already travelled since the measurements were taken, even when the network was quick to respond.

Several choices limited the amount of work done on the car.

- Running the node requires NumPy and the ROS dependencies. Its code, fixed parameters and weights live in one node file and load at startup.
- If a scan exceeds 2,048 LiDAR points or there are more than 40 detections, the observer requests a stop. The cache and grids in the first note also help keep the work per step bounded.
- The 0.12 s limit for continuing briefly after losing the road during a bypass applies to the entire callback.
- Automated tests check the outputs. Timing limits use measurements taken on the car.

## Training

The final version was V6. It started from V5, which had already run on the car, and continued training in the more realistic simulator described in the next note.

1. **Adapt the Critics first.** We took the V5 Actor, its final Critics and its target networks, which are slowly updated copies used to compute the value targets. Changes to the sensors and throttle made the old value estimates less reliable. We collected 5,000 steps of experience, then trained only the Critics for the first 20,000 updates before letting the Actor learn too. Optimiser state, exploration temperature and the replay buffer were reset for this fine-tuning run.
2. **Keep the behaviour-cloning objective throughout training.** A weight of about 80 on the cloning term encouraged the Actor to match teacher commands. The teacher supplied examples of holding a side while going around an obstacle and 432 additional demonstrations of passing boards close to the cones. We discarded entire failed runs, including their opening segments.
3. **Use small learning rates.** The settings are listed below.
4. **Sample tasks in fixed proportions.** The mix was 25% clear roads, 55% passable boards and 20% fully blocked roads. Half the passable boards were close to the cone row so the hardest passes would appear often.
5. **Use reward as a training signal.** Forward progress earned reward when the road was known, scaled down for heading error. Time, lateral error, heading error, steering effort, overspeed and driving fast with poor road information incurred penalties. Near a board, the weight for keeping to the centre line dropped from 2.0 to 0.35 to allow a detour. A safe pass earned +5, completing the course earned +10 and stopping at a confirmed blockage earned +5. A collision, departure or prohibited reverse cost 50 points. Sitting still was penalised except when stopping was justified. Stalls were logged as truncated episodes, so a car stopped by a passable board could be distinguished from a correct stop at a blocked road.
6. **Select the Actor on a fixed development set.** Every 20,000 steps, we evaluated the candidate on 57 fixed episodes. The main comparison was the number of successful runs. Ties were resolved using obstacle passes, collisions and departures. Only a stronger candidate replaced the current best checkpoint.

| Setting | Value | Role |
| --- | --- | --- |
| Actor learning rate | 1e-5 | Small updates help preserve useful behaviour from V5 |
| Critic and temperature learning rates | 1e-4 | Let the value estimates and exploration setting adapt faster |
| Discount factor | 0.99 | Weight given to future rewards |
| Target-network update coefficient | 0.005 | How far each target moves towards the current Critic |
| Batch size | 256 | Experiences used per update |
| Replay buffer | 200,000 experiences | Maximum number of stored experiences |
| Initial entropy coefficient and target entropy | 0.1 and −2 | Control how much the Actor is encouraged to explore |
| Behaviour-cloning weight | About 80 | Strength of the teacher-matching term |

![V6 training from 0 to 600k steps. Panel a shows success over the latest 100 training episodes. Panel b shows successes on 57 fixed development cases every 20k steps. Green candidates replaced the retained Actor and grey candidates did not. The blue line tracks the retained model. Panel c shows Critic loss and cloning mean squared error on a log scale. Panel d shows the entropy coefficient and cloning weight. Orange shading marks the Critic-only phase, and the dashed line marks resumption at 300k. The run used seed 41.](notes/sac-pid-asymmetric-actor-critic/training.gif)

## What imitation improved and what it cost

An early V3 comparison tested imitation learning on single-sided tracking and obstacle avoidance. Both SAC models used seed 41, network width 128, a budget of one million steps and the same PID, observations and simulator. These figures are from Table 53 of the course logbook.

| Controller | Task score out of 100 on 200 fixed cases | Departures in 160 harder cases |
| --- | ---: | ---: |
| PID only, same settings | 60.03 | 21 |
| SAC and PID without imitation | 42.91 | 20 |
| SAC and PID with imitation | 72.85 | 31 |

Imitation improved the task score by 12.82 points over PID alone. The 95% interval for that difference, estimated from the fixed cases, was [7.01, 18.65]. On the harder set, departures rose from 21 to 31. V6 kept behaviour cloning while comparing successful passes, collisions and departures separately when selecting models.

## What the training records show

- Early fine-tuning initially made the results worse. Between 40k and 120k steps, successes fell to 24–27 on the development set and collisions reached 11 before recovering. That period would look discouraging on the training curve alone.
- The retained Actor came from 580k steps. On the development set it succeeded in 36/57 cases, passed 27 boards, collided four times and left the lane three times. The last checkpoint at 600k reached 33/57 and the starting V5 Actor reached 28/57 in the new simulator.
- From 300k to 600k, training success stayed near 0.6. The best development result rose from 34 to 36, and the Critic loss and cloning error plateaued early.
- The records come from one seed and demonstrations selected from successful runs. They give limited information about variability, coverage and safety beyond the development cases.

The teacher itself required validation. The V5 teacher initially passed 118 of 150 fixed qualification episodes. After geometry and visibility fixes it passed 132. We checked full runs and kept examples only from teacher episodes that passed.

## Limitations

- We trained with one seed and repeatedly used the development set without a separate held-out evaluation.
- Results from different simulators cannot directly rank the starting model against the comparison models.
- The final controller includes explicit rules as well as the Actor. The tests leave open whether increasing Critic size or training time could help with missing reference lines, throttle dead zones or conflicting clearance criteria.

## Summary

The PID baseline gives the network a useful starting point and the mixer bounds the combined commands. Keeping the Actor small makes deployment easier to check, while the Critics can use more capacity during training. The main measured delays came from the age of the sensor data. During fine-tuning, let the Critics adapt to the changed simulator before updating the Actor. A million steps of training and a higher average score tell only part of the story. Evaluate checkpoints using task outcomes, and inspect failures alongside teacher coverage, the requested and applied commands, and the evidence for the reference line.

## References

- Haarnoja, T., Zhou, A., Abbeel, P., Levine, S. Soft Actor-Critic: Off-Policy Maximum Entropy Deep Reinforcement Learning with a Stochastic Actor. ICML 2018.
- Johannink, T., Bahl, S., Nair, A., et al. Residual Reinforcement Learning for Robot Control. ICRA 2019.

## Related notes

- [The car's 18 inputs, short-term memory and safety checks](/projects/obs18-memory-and-safety)
- [Calibrating the simulator and fine-tuning for the real car](/projects/sim2real-actuator-and-latency)
- [How the car switches between controllers](/projects/chain-integration-switching)
