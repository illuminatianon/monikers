# Monikers Announcer Lab

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React/Vite browser UI with a local Node server (user-selected React stack).

## Users

An operator developing and evaluating AI announcer personas at a desktop workstation.

## Product Purpose

A standalone experiment harness to run scripted Monikers events through an LLM and Seed-TTS, listen, inspect dialogue and modifiers, compare sessions, and measure event-to-playback latency.

## Positioning

The event script is authoritative; persona, inference, speech and playback are independent experimental layers, with reproducible session snapshots and per-stage timings.

## Operating Context

Local developer workstation; editable persona and scenario files; OpenRouter credentials held server-side; session transcripts and audio persisted locally.

## Capabilities and Constraints

Simulated events only; no game-state machine, scoring validation, player rotation, authentication or production deployment. Sequential baseline first; streaming experiments only if supported. Live, manual, pregeneration, replay and direct TTS audition. Failures are inspectable and retriable by stage. No baseline inference cache.

## Evidence on Hand

The supplied implementation brief defines the Tournament Official persona, two shortlisted voices and a complete game scenario. Provider capability documentation must be checked before implementation; no real session recordings or benchmark results exist yet.

## Product Principles

- Keep provider-specific details out of personas and event data.
- Preserve every generation and the configuration that produced it.
- Distinguish measured playback latency from provider first-byte latency.
- Prefer transparent, editable artifacts over production infrastructure.
