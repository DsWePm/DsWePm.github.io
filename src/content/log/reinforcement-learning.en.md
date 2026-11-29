---
title: How the car learned to follow the road and go around obstacles
date: 2026-10-25
kind: skill
category: ai
dossier: FILE-02
tags: reinforcement-learning, sac, imitation-learning, pid
summary: The methods behind an AI for Robotics course project. How the car estimated a road marked on one side, how we trained its controller and why departures mattered even as the task score rose.
---

For our AI for Robotics course project (ELEN90095) at the University of Melbourne, yellow cones marked the lane's left boundary and blue cones marked its right boundary. Where just one row remained, the car had to estimate its route from that boundary. Imagine a row of blue cones on the right, with a board hiding several of the cones farther ahead. LiDAR can still see the board, but the car has three decisions to make in quick succession. Which way around? Is there enough room to turn? Where can it rejoin the road afterwards? This article explains how I approached those questions on single-sided roads.

## How the car estimates where to drive

The camera reports the position and colour of the cones. With two rows visible, the program estimates a centre line between them. With one visible row, it connects the cones into a boundary, then shifts it toward the middle of the lane by half the assumed width. The assumed width is 0.8 metres, so a blue boundary on the right shifts about 0.4 metres to the left. The resulting reference line covers the nearby road supported by cone detections or recent observations.

When the board blocks the camera, the program briefly keeps previously seen road points. As the car moves, it updates their positions relative to the car using wheel speed and the measured rotation of the car body. If the points get too old or a new set of cones fails to connect to the remembered road, the usable line shortens and can eventually disappear. On each step the controller gets 18 values, including how far it is from the estimated centre line, where the one-metre-ahead target is and roughly how much space is available on either side of the board. The interface gives missing measurements special values so the controller can distinguish them from normal readings.

## What PID, SAC and imitation each do

**PID provides basic road following.** The controller sets the steering from the car's position and heading relative to the reference line. It adjusts drive using the difference between actual and target speed. This gives the car a way to follow a clearly marked road from the start of training.

**SAC learns to adjust the two commands.** Soft Actor-Critic is a reinforcement learning algorithm. The network tries changes to drive and steering in simulation, such as slowing down sooner or steering a little further, and the training program gives rewards based on what happens next. Making progress, passing a board safely and stopping when the road is blocked earn points. Hitting a board, leaving the lane and accidentally reversing during a forward-driving task incur penalties. Learning an adjustment to the PID command is called residual learning.

**Behaviour cloning gives the network examples to learn from.** A demonstration program in the simulator can read the exact positions of the road and boards, so it can show how to drive in a given situation. The early setup introduced demonstrations in stages and kept an imitation objective as SAC continued to explore. The network that drives the car always uses the inputs derived from its onboard sensors. Later versions used demonstrations from successful complete runs and added examples with boards close to the cone boundary.

The physical car also runs separate checks. A gap beside a board can look wider than the car, yet the body can need more room as it turns. The program checks that space using LiDAR and the estimated road. An explicit rule can take over to guide the car around a board, and the car can slow or stop if clearance or sensor information is insufficient.

## Comparing the three controllers

The early comparison kept the PID settings, observations and simulator the same. The two SAC models used the same random seed and each trained for **one million steps**. We then evaluated both alongside PID alone. A step is one control update and one advancement of the simulator. The 200 fixed cases give a task score out of 100, with 40 points for finishing, 20 for safe obstacle passage, 10 for stopping on blocked roads, 20 for safe progress and 10 for pace on completed runs. A separate set of 160 harder cases tested the controllers under more challenging layouts and sensing conditions.

| Controller | Task score on 200 fixed cases | Departures on 160 harder cases |
| --- | ---: | ---: |
| PID only | 60.03 | 21 |
| PID + SAC, without imitation | 42.91 | 20 |
| PID + SAC + imitation learning | **72.85** | 31 |

In this experiment, the controller trained with imitation scored **12.82 points** higher than PID alone and left the lane **10 more times** on harder cases. I kept the demonstrations for later training and changed how I selected models, checking completion, collisions, departures and stops by scenario. For instance, stopping is the right outcome on a blocked road and a failure when there is room to pass. The comparison used one training seed, so the results describe that training run and those cases.

## Moving from simulation to the physical car

The physical car exposed two effects our first simulator did not capture. With too little throttle the car would not move, and sustained braking could send it into reverse after it stopped. Camera measurements also arrived late. In two diagnostic logs their median age at the point of use was 264 milliseconds. The car had already moved by the time the controller acted on the cone positions. I added startup throttle, braking behaviour and sensor delays to the simulator, then fine-tuned an existing model.

The vehicle logs also helped disentangle two stops that looked alike from outside. In one, the car could still see several cones beside the board, but could not connect them to a path that began near its current position. In the other, it had a usable reference line, but the LiDAR check found too little room to turn. The first case called for better recovery of the route after a bypass. The second called for checking that the bypass and stop rules agreed about the clearance the body needed.

The team completed one physical run from lane following to reverse parking. It showed the three modules handing over as the road changed. Repeat runs under the same conditions would be needed to establish which layouts and board placements the system can handle consistently. The project page has the course rules, my contribution and a clip of the car. [Course project and physical demonstration](/projects/sac-autonomous-car)

The comparison and diagnostic records are in sections 1, 11 and 12 of the Team Asp course logbook. Table 53 contains the early three-way comparison.
