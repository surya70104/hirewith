# 0015: Office location picker uses OpenStreetMap and stays private

- Status: Accepted
- Date: 2026-12-14
- Decided by: team

## Context
Roles need the office's place on a map. The app has no dependencies (ADR-0001) and runs on a free plan. Some clients hide their name.

## Decision
Draw OpenStreetMap tiles with a small script of our own and look addresses up with Nominatim: no key, no library. The office location is internal: apply pages, Google Jobs and messages do not use it.

## Consequences
The browser fetches tiles and addresses from openstreetmap.org, so that service sees the area being viewed. Its usage policy allows light use only, with attribution; heavy use needs a paid tile provider. Laptop location can be off by kilometres, so the pin can always be moved.

## Alternatives considered
Google Maps: better addresses and search, but needs an API key with billing. Leaflet: a library to copy into the repo and maintain.

## Applies to
Journey 02, FEAT-028, `public/map-picker.js`.
