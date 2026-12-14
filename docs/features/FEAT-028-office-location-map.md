# FEAT-028: Choose the office location on a map

- Status: In progress (branch `map-location`)
- Journey: 02
- ADRs: 0001, 0015

## Problem
A hiring manager can only type a city name. The exact office a role sits in is not recorded.

## Outcome
On the role form, "Choose on map" records the office address and coordinates, from the device's live location or by placing the pin.

## Scope
- In: New role form and Requirements tab; live location; search by place name; paste Google Maps coordinates or a full link; drag or click to place the pin; short address lookup; city filled into Locations when it is empty.
- Out: showing the address to applicants, search-as-you-type, Google Maps inside the app (needs an API key), distance-based scoring.

## Design
- One role form field, `officeLocation`: `address (lat, lng)`. It can also be typed or uploaded.
- `public/map-picker.js` draws OpenStreetMap tiles; the address comes from Nominatim reverse geocoding.
- Live location uses the browser's geolocation, only when its button is clicked (needs HTTPS or localhost).

## Acceptance criteria
- [x] Given "Use my live location" and permission, then the pin moves there and the accuracy is shown.
- [x] Given a drag or click on the map, then the pin and address follow.
- [x] The address does not appear on the apply page.

## Tests
`test/location.test.js`.
