# War Room mobile tour — December 8, 2026

- Request: make the private War Room move closer to the supplied camera-tour reference.
- Before: an old mobile stacked-layout rule disabled camera transitions even after the wider mobile floor was introduced, so the tour jumped between workers. After: the existing receipt-backed camera uses the same eased pan as desktop on mobile; reduced-motion users still receive no camera transition.
- File: `admin-war-room.css`. No worker state, schedules, publishing, or receipt data changed.
- Verification: site build and production visual review pending. Local only until deployed. This fixes one motion discrepancy and does not claim a frame-accurate recreation of the video.
