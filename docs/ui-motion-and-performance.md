# UI motion and performance

CrewBot keeps interface motion short and inexpensive. Transitions use CSS; there is no animation runtime added to the application.

## Motion rules

- Buttons give pressed feedback and transition only color, background, borders, opacity, shadows, and transforms.
- Page and chat changes, dialogs, the local-access drawer, and sidebar collapse/expand use short opacity, transform, and width transitions. The sign-in check uses a gentle Agent-face float and orbit while the app is connecting; there is no separate startup splash.
- CrewBot respects `prefers-reduced-motion`. That setting reduces transitions to an immediate change and disables smooth scrolling.
- Message rows and large lists do not animate individually. Their contents and heights can change while a response streams, so animating each row would add work and distract from the new text.
- Avoid `transition-all` for new controls. Name only the properties that should move, and keep animated properties to opacity and transforms when possible.

## Rendering and loading

- Large views, the browser tab, file picker, local-access drawer, and Markdown renderer load only when needed.
- While a model response is streaming, CrewBot displays plain text. It renders Markdown after the reply is complete, avoiding a full Markdown parse for every token.
- Markdown components are memoized so unchanged messages do not re-render just because another part of the chat updates.
- The separate Megathread pet window owns its speech worker. Its large WASM file remains lazy-loaded when voice starts; it does not delay the main chat window.

## Build warnings

The Vite adapter removes the Moonshine package's Node-only worker setup from browser bundles and strips two Zod documentation comments that Rollup otherwise reports as false-positive pure-annotation warnings. The adapter checks the pinned Moonshine source before changing it, so an upstream implementation change fails clearly instead of silently altering new code. The normal production UI build should finish without warnings.
