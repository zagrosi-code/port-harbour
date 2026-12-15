# Changelog

## 0.3.0 – Yacht Club – 2026-12-15

- Spot explicit SSH, SOCKS and kubectl forwards. Mark other visible TCP listeners as forwards from the Sockets tab.
- Filter for connected or idle listeners, see the last observed connection and watch moored yachts turn into deck parties. Thanks to [OrcaCl](https://github.com/zagrosi-code/port-harbour/discussions/1) for the idea.
- Mute both views, silence hidden views and close the harbour without stopping monitored services.
- See connection counts and forward labels in the terminal and JSON scanner. Protect processes that own detected forwards from accidental termination.

## 0.2.0 – 2026-12-02

- See which project and framework own a listening port. Port Harbour recognizes common launch patterns for Next.js, React, Vite, Angular, Express, Spring Boot, Django, Flask, PostgreSQL, MongoDB, and Redis, including on custom ports.
- Find sibling services under their shared project root in the socket list. Filter by project or framework, or select a boat to inspect its owner. Conventional port hints are labelled separately.
- Keep the same terminal socket selected across scans and sorting. Process termination rechecks the selected owner before signalling.
- Recover from scanner restarts and Docker interruptions. Newly opened views receive the latest available scan or startup error.
- Switch harbour themes without waiting for another scan, and dismiss first-run help in narrow sidebars using the keyboard or mouse.
