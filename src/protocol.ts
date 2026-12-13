import { Schema as S } from "effect";
export const Contribution = S.String.check(S.isPattern(/^[A-Za-z0-9+/]{43}=$/));
export const DisplayName = S.String.check(
  S.isTrimmed(),
  S.isMinLength(1),
  S.isMaxLength(32),
  S.isPattern(/^[^\p{Cc}\p{Cs}\u2028-\u202e\u2066-\u2069]+$/u),
  S.makeFilter((s) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(s)),
).pipe(S.brand("DisplayName"));
export type DisplayName = typeof DisplayName.Type;

const seconds = S.Finite.check(S.isGreaterThanOrEqualTo(0));
const instant = S.Finite.check(S.isGreaterThanOrEqualTo(0));
const jpeg = S.String.check(
  S.isMaxLength(2000000),
  S.isPattern(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/),
);
const Frame = S.Struct({ time: seconds, image: jpeg });
export type Frame = typeof Frame.Type;
const Chat = S.Struct({
  text: S.String.check(S.isMaxLength(1500)),
  time: S.optional(seconds),
  image: S.optional(jpeg),
});
export type Chat = typeof Chat.Type;
const state = { time: seconds, paused: S.Boolean };
const Sample = S.Struct({
  type: S.Literals(["action", "buffer", "tick"]),
  ...state,
  duration: seconds,
  stalled: S.Boolean,
});
export type Sample = typeof Sample.Type;
const PlayerEvent = S.Union([
  Sample,
  S.Struct({ type: S.Literal("quickFrame"), frame: Frame }),
  S.Struct({
    type: S.Literal("frames"),
    frames: S.NonEmptyArray(Frame).check(S.isMaxLength(16)),
  }),
  S.Struct({ type: S.Literal("gone") }),
  S.Struct({ type: S.Literal("blocked") }),
  S.Struct({ type: S.Literal("autoplay") }),
]);
export type PlayerEvent = typeof PlayerEvent.Type;
const Command = S.Union([
  S.Struct({ type: S.Literal("capture") }),
  S.Struct({ type: S.Literal("history"), keep: S.Boolean }),
  S.Struct({
    type: S.Literal("toolbar"),
    russian: S.Boolean,
    reveal: S.Boolean,
  }),
  S.Struct({
    type: S.Literal("apply"),
    paused: S.Boolean,
    time: S.NullOr(seconds),
    rate: S.Finite.check(S.isBetween({ minimum: 0.5, maximum: 2 })),
  }),
]);
export type Command = typeof Command.Type;
const device = S.Literals(["audio", "video"]);
export type Device = typeof device.Type;
const id = S.String.check(S.isUUID(4));
const candidate = S.Struct({
  candidate: S.String.check(S.isMaxLength(4096)),
  sdpMid: S.NullOr(S.String),
  sdpMLineIndex: S.NullOr(S.Int),
  usernameFragment: S.optionalKey(S.NullOr(S.String)),
});
const call = { type: S.Literal("call") };
const Call = S.Union([
  S.Struct({ ...call, event: S.Literals(["hello", "ack"]) }),
  S.Struct({ ...call, id, event: S.Literals(["ring", "accept", "end"]) }),
  S.Struct({
    ...call,
    id,
    event: S.Literal("device"),
    kind: device,
    on: S.Boolean,
  }),
  S.Struct({ ...call, id, event: S.Literal("ice"), candidate }),
  S.Struct({
    ...call,
    id,
    event: S.Literals(["offer", "answer"]),
    sdp: S.NonEmptyString.check(S.isMaxLength(32000)),
  }),
]);
export type Call = typeof Call.Type;
export const VideoLink = S.Struct({
  url: S.String.check(
    S.isMaxLength(4096),
    S.makeFilter((raw) => {
      try {
        const u = new URL(raw);
        return (
          /^https?:$/.test(u.protocol) &&
          !u.username &&
          !u.password &&
          raw === u.href
        );
      } catch {
        return false;
      }
    }),
  ),
  title: S.String.check(
    S.isMaxLength(160),
    S.isPattern(/^[^\p{Cc}\u202a-\u202e\u2066-\u2069]*$/u),
  ),
});
export type VideoLink = typeof VideoLink.Type;
const Control = S.Union([
  S.Struct({ type: S.Literal("shareVideo"), video: VideoLink }),
  S.Struct({ type: S.Literal("videoDeclined") }),
  S.Struct({ type: S.Literal("videoAccepted"), url: VideoLink.fields.url }),
  S.Struct({ type: S.Literal("profile"), name: DisplayName }),
  S.Struct({ type: S.Literal("typing"), active: S.Boolean }),
  S.Struct({ type: S.Literal("leave") }),
  S.Struct({ type: S.Literal("friend"), contribution: Contribution }),
  S.Struct({ type: S.Literal("friendsAvailable") }),
  Call,
  S.Struct({ type: S.Literal("ping"), at: instant }),
  S.Struct({ type: S.Literal("pong"), start: instant, at: instant }),
  S.Struct({ type: S.Literal("ready"), ready: S.Boolean }),
  S.Struct({ type: S.Literal("action"), ...state, at: instant }),
  S.Struct({
    type: S.Literals(["timeline", "buffer"]),
    ...state,
    stalled: S.Boolean,
    at: instant,
  }),
]);
export type Control = typeof Control.Type;
const packet = S.String.check(S.isMaxLength(64000));
export const parseChat = S.decodeUnknownOption(
  packet.pipe(S.decodeTo(S.fromJsonString(Chat))),
);
export const parseControl = S.decodeUnknownOption(
  packet.pipe(S.decodeTo(S.fromJsonString(Control))),
);
export const parsePlayerEvent = S.decodeUnknownOption(PlayerEvent);
export const parseCommand = S.decodeUnknownOption(Command);
