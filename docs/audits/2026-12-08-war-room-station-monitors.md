# War Room station monitors — December 8, 2026

Requested: make the shared War Room resemble Kobe's supplied moving neon room and show the real work at each station. The original video shows small workers beside upright screens with named work; the signed-in production scene on December 8 showed neon monitors containing three decorative bars, while real status and details appeared only below the desks and in the inspector.

The local change replaces those bars with the same escaped station name, status, and receipt summary already supplied to the inspector. The small on-screen summary is truncated visually and the full summary remains in the inspector. It does not add or claim an agent, change receipt status or motion, read additional data, or affect posting, approvals, payment, VIP access or schedules. Affected: `admin-war-room.js`, `admin-war-room.css`.

Verification so far: syntax check, production site build, and five site preparation tests passed. The prior production scene and genuine populated receipts were inspected in Arc at desktop width. The changed scene has not yet been rendered or deployed; verify its populated desktop, 320px and 390px layouts and station selection after the current unrelated site release finishes. Compare the monitor treatment against the supplied video and keep the current production app if it fails. State: local only.
