# ThaniVazhi

Mobile street map with driving directions and optional, one-way location sharing.

Serve the public directory over HTTPS or run `python3 -m http.server 8000 --directory public` and open http://localhost:8000. Vercel serves the same directory. No build, database or API key required.

## Using the map

Allow location access, search with Enter or drop a pin. Select Driving directions, review All turns and tap Start. The next maneuver uses GPS proximity. Short turns, GPS drift and missed turns can affect prompts. No voice, offline coverage or live traffic. This is a personal prototype. Follow road signs.

## Friends

Open Friends on both devices. The person requesting access enters the other device's code. Verify the requester's full code over a trusted channel before accepting. Codes identify sessions, not people. Set your display name under Friends. Names are self-chosen and saved on each device. A request sends the requester’s name. Approved GPS updates include the sharer’s name. Verify the full session code before approving. Sharing is one-way for up to 30 minutes per approval. Stop removes a connection. End session closes all. Keep both pages open. Hidden pages pause sending and may resume while approval is valid. A recipient can record locations. Direct WebRTC connections can fail on restricted networks.

## Data and services

Leaflet draws labelled streets, neighbourhoods, landmarks, parks, water, buildings and orange railway points from OpenFreeMap vector tiles using Canvas. The bundled decoder uses @mapbox/vector-tile 2.0.4 and pbf 4.0.1, with licenses in public/reader-licenses.txt. Photon receives submitted queries and rounded map centre. OSRM receives driving endpoints, including when rerouting. PeerJS Cloud handles signaling. Network addresses may be visible to peers and providers. The application maintains no server-side account, GPS log or location database. Service providers may log requests. Use dedicated search, routing and signaling infrastructure before scaling beyond occasional personal tests.

## Smoke test

1. Allow GPS and confirm the blue dot. Repeat with permission denied and confirm the map remains usable.
2. Search for a local landmark, preview a drive and inspect the turn list. Start and end navigation. Repeat with a dropped pin.
3. On two devices verify no marker appears until approved. Decline and request again. Approve and use Show everyone. Confirm the viewer's own GPS is not shared back.
4. Repeat with a third device and verify independent removal, expiry and stale marker clearing.
