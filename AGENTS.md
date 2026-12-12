# Duet

- Make watching together feel like inviting someone to sit next to you. Lead with the person and the next action. Keep diagnostics out of the main flow. Write UI text in English and Russian.
- Keep sessions between two browsers. No accounts, signaling service or relay. Preserve the private invitation and reply, mutual consent to save a friend, and separate consent for each device. Permission alone never starts broadcasting. Keep drafts and unsent frames local.

## TypeScript and Effect

- Before changing TypeScript or tests, load [the local Effect skill](.agents/skills/effect/SKILL.md) and read the references it selects. Follow it against the installed Effect v4 version. The skill comes from [kitlangton/skills at 71195e3](https://github.com/kitlangton/skills/tree/71195e36024ebd2e66c5beac946e81eafd5abc43/skills/effect).
- [Parse, don't validate](https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/). Decode unknown input once at each boundary with Effect Schema. Pass the parsed value onward. For example, keep the parsed nickname while waiting for a friend instead of reading the field again. Never bypass the parser with casts or non-null assertions.
- Use strict static types, branded values and exhaustive algebraic data types for decisions. Compose workflows in Effect. Provide real services through layers, keep expected failures typed and scope background work to its owner.
- No mocks, stubs or fake devices, including in tests. Exercise real Chrome profiles, WebRTC, storage and media. Report unavailable hardware checks separately.

## Verification

- Edit `src/`, then rebuild the tracked scripts in `extension/`. Run `npm test` before handoff. It runs the type check, build and two-profile Chrome journey. Set `CHROME` to Chrome for Testing and install FFmpeg if outside an orb.
- Check UI changes at narrow panel widths. Inspect actual Chrome screenshots before updating the README. A panel page in a tab cannot verify native prompts or panel behavior. Keep invitation codes, QR images and personal data out of screenshots.
