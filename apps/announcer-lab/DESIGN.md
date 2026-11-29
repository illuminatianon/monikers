# Monikers Announcer Lab — interface system

## Role

A desktop operating surface for configuring, running and reviewing an announcement experiment. Information density and explicit states take precedence over decoration.

## Structure

Three-column workbench: configuration and scenario files at left, event queue and transcript in the center, saved sessions, measurement and audition at right. At narrower widths the analysis rail moves below the workspace, then all regions stack. The top bar owns local credential status.

## Type and color

Public Sans, 13px base; headings use compact weight and size steps; monospaced type is reserved for identifiers and JSON. Slate-blue header `#253e58`, cool sea-glass field `#dfe7e9`, pale green configuration rail `#edf2f0`, pale blue analysis rail `#e9f0f2`, saturated blue action `#27678b`, mint accent `#84d1c4`. Error, pause, running and complete states have distinct tinted surfaces and text. Numerals use tabular figures.

## Components and behavior

Native inputs, selects, buttons, textareas and audio controls. A chronological queue anchors the current event; the transcript preserves selectable variants. Transport controls group run mode, generation policy and session execution. Focus rings, hover and disabled states remain visible; reduced-motion preference disables transitions. Raw event JSON and all recorded metrics can be expanded without crowding the primary reading path.

## Boundaries

Do not confuse server first-byte timing with browser playback. Do not put credential material in client bundles or session exports. Modifier warnings stay distinct from synthesis errors. Keep the workbench comprehensible at desktop scale and stack rather than squeeze at narrow widths.
