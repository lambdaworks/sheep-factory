---
enabled: false
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "@daily"
displayName: Do something
worker: builder
---

Do this work
