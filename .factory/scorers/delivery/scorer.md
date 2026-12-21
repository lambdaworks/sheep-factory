---
name: Delivery efficiency
scopeMode: task
model: herdr-checks-v1
samplingRate: 100
passingScore: 0.8
labels:
  - {value: clean, score: 1}
  - {value: needs-work, score: 0}
---
Mark clean only when the first attempt passes the available checks and has no blocking findings.
