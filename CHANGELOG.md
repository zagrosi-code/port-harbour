# Changelog

## 0.2.0 – 2026-12-02

- See which project and framework own a listening port. Port Harbour recognizes common launch patterns for Next.js, React, Vite, Angular, Express, Spring Boot, Django, Flask, PostgreSQL, MongoDB, and Redis, including on custom ports.
- Find sibling services under their shared project root in the socket list. Filter by project or framework, or select a boat to inspect its owner. Conventional port hints are labelled separately.
- Keep the same terminal socket selected across scans and sorting. Process termination rechecks the selected owner before signalling.
- Recover from scanner restarts and Docker interruptions. Newly opened views receive the latest available scan or startup error.
- Switch harbour themes without waiting for another scan, and dismiss first-run help in narrow sidebars using the keyboard or mouse.
