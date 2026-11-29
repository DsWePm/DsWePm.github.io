---
title: A self-driving car with PID, SAC and imitation learning
date: 2026-10-25
category: ai
status: shipped
cover: images/projects/autonomous-car.webp
tags: reinforcement-learning, sac, behavior-cloning, simulation
summary: An AI for Robotics course project at the University of Melbourne. Our car followed a cone-marked course, negotiated obstacles and reversed into a bay. I built the shared road observation and single-sided controller and contributed to system integration.
---

This was a team project for **AI for Robotics (ELEN90095)** at the University of Melbourne. We used an onboard camera and LiDAR to drive a small car around a lab course marked with traffic cones, negotiate obstacles and reverse into a parking bay. In the direction of travel, **yellow cones mark the left boundary and blue cones mark the right**. With both rows visible, the car can estimate the centre of the lane. Where the course has just one row, the car uses the cone colour, the shape of that boundary and an assumed lane width to estimate where to drive.

## The course

| Section | What the car had to do |
| --- | --- |
| S1 · Two cone rows | Stay between the cone rows on straights and bends. |
| S2 · Obstacles | Go around a board if there is room. Stop when the lane is blocked, then resume on its own once a removable barrier is lifted. |
| S3 · One cone row | Follow the remaining cone row, judge whether there is room to go around a board and find the route again afterwards. |
| S4 · Reverse parking | Find the U-shaped bay on the right at the end of the course and reverse in, finishing as straight and centred as possible. |

My main task was S3. One of the hardest cases was a board blocking the camera's view of the only cone row. LiDAR could still detect the board, but the camera temporarily lost sight of the road beyond it. The car had to decide whether to slow down and go around the board or stop because it had too little space or too little information. That depended both on the width of the gap and on how much space the car's body would sweep through as it turned.

## What I did

1. **Estimated the road ahead.** I connected detected cones into boundaries and estimated a short path for the car to follow. During brief gaps in visibility, the system kept a few recently seen road points and updated their positions as the car moved. I turned the sensor data into 18 inputs for the team's road controllers, including distance from the centre line, how sharp the bend was and how much space was available on each side of an obstacle.
2. **Trained the controller for single-sided roads.** PID produced a starting steering and drive command for following the route. Soft Actor-Critic (SAC) learned how to adjust those commands by driving in simulation. Behaviour cloning gave the network examples to imitate. Near obstacles, the system also checked the space needed by the car and could hand over to an explicit bypass rule or stop.
3. **Adapted the controller to the physical car.** I measured sensor delays and the throttle range in which the car would fail to start, added those effects to the simulator and continued training. I also contributed to integration, so the team's controller for two-sided roads, my single-sided controller and a teammate's parking module could hand over automatically as the road changed.

## Results

**Simulation comparison.** An early experiment ran three controllers on the same cases. Both SAC versions trained for one million steps using the same training seed. The task score includes completing routes, passing obstacles safely and stopping on blocked roads. The departures column counts runs on a separate, harder set.

| Controller | Task score out of 100 on 200 fixed cases | Departures on 160 harder cases |
| --- | ---: | ---: |
| PID only | 60.03 | 21 |
| PID + SAC | 42.91 | 20 |
| PID + SAC + imitation learning | **72.85** | 31 |

With imitation, the overall score was **12.82 points** higher than PID alone, while departures increased on harder cases. In later development I kept the imitation objective and checked individual outcomes such as hitting an obstacle, leaving the lane or stopping where the car could have continued.

**Physical-car demonstration.** On 2 November 2026, the team completed one run from the start to reverse parking on Car 13 in about 64 seconds. The car drove the two-sided section, switched controllers when one cone row ended, then found the bay on the right and reversed in. In two separate diagnostic runs, the car also stopped because it could not find the route again after going around a board or because it lacked turning clearance. These runs helped locate the remaining problems on single-sided roads.

![Excerpt from the physical-car demonstration. The strip shows which controller is driving as the car switches from the two-sided section to the single-sided section and then to parking.](notes/chain-integration-switching/real-chain.gif)

## Technology stack

- **Perception and road estimation** · Camera-based cone detection, 2D LiDAR, wheel speed and an inertial measurement unit (IMU) for estimating the nearby road, car motion and clearance around obstacles.
- **Control and learning** · PID, Soft Actor-Critic and behaviour cloning, with Python and PyTorch for training a network that adjusts the baseline commands.
- **Simulation and deployment** · DreamGym for training and repeatable comparisons, NumPy to run the trained network on the car, and ROS to receive sensor data and send commands.

## Methods and analysis

The [training methods and failure analysis](/log/reinforcement-learning) explain why PID was the starting point, where the demonstrations came from and why the departures matter even when the overall score improves. The project notes below cover road estimation, training, adaptation to the physical car and system integration.
