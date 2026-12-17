# LifeBoard Product Brief

## Purpose

LifeBoard is a calm personal workspace for checking daily context, planning small tasks, using private browser utilities, and keeping useful references together.

## Audience

LifeBoard is designed for an individual who wants practical daily information and lightweight organization without accounts, team workflows, or cloud complexity.

## Implemented Product

- Home overview connected to real module state
- Read-only Calendar aggregation for Todo due dates and Countdown targets
- Weather assistant with city search, current conditions, and forecasts from Open-Meteo and supported optional providers
- Locally persisted todos and countdowns
- Private in-browser text and data tools
- Locally persisted bookmarks with categories and pinning
- Settings for appearance, local data status, backup, restore, privacy, and clearing
- Responsive app shell with desktop and mobile navigation
- Light, dark, and system themes

## Privacy Model

LifeBoard is local-first. It has no user accounts, analytics, or cloud sync. Personal content and saved preferences stay in browser storage; tools process input in memory. Backups are files the user controls, not uploads.

Weather is the network exception. Open-Meteo handles search and forecasts directly; optional Xiaomi and Caiyun forecasts and AMap geocoding use LifeBoard's same-origin API routes. The weather page asks before requesting device location and sending coordinates to BigDataCloud for a place name and to the selected forecast provider. Optional Home auto-location is configured separately and requires browser permission. Weather services do not receive to-dos, bookmarks, or tool input.

## Product Principles

- Be useful before decorative.
- Keep user data local and boundaries explicit.
- Favor calm hierarchy over dashboard density.
- Use real state and honest empty or error messages.
- Keep navigation visible and predictable.
- Avoid fake metrics, unnecessary charts, and performative complexity.
