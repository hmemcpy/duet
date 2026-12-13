import { Context, Effect, Layer, Schema as S } from "effect";
import { DisplayName } from "./protocol";

export const Language = S.Literals(["", "en", "ru"]);
export const websiteAccess = Effect.tryPromise(() =>
  chrome.permissions.contains({ origins: ["https://*/*", "http://*/*"] }),
).pipe(Effect.orElseSucceed(() => false));
export function openSiteSettings() {
  return chrome.tabs.create({
    url: `chrome://extensions/?id=${chrome.runtime.id}`,
  });
}
const Preferences = S.Struct({
  name: S.optionalKey(DisplayName),
  language: S.optionalKey(Language),
  floating: S.optionalKey(S.Boolean),
  lowData: S.optionalKey(S.Boolean),
});
interface Preferences extends S.Schema.Type<typeof Preferences> {}
class StorageError extends S.TaggedError<StorageError>()("StorageError", {}) {}
export class Settings extends Context.Service<
  Settings,
  {
    readonly read: () => Effect.Effect<
      Preferences,
      StorageError | S.SchemaError
    >;
    readonly save: (change: Preferences) => Effect.Effect<void, StorageError>;
  }
>()("Duet/Settings") {}
export const settingsLayer = Layer.effect(
  Settings,
  Effect.gen(function* () {
    const storage = chrome.storage.local;
    const read = Effect.fn("Settings.read")(function* () {
      const raw = yield* Effect.tryPromise({
        try: () => storage.get(Object.keys(Preferences.fields)),
        catch: () => new StorageError(),
      });
      return yield* S.decodeUnknownEffect(Preferences)(raw);
    });
    const save = Effect.fn("Settings.save")(function* (change: Preferences) {
      yield* Effect.tryPromise({
        try: () => storage.set({ ...change }),
        catch: () => new StorageError(),
      });
    });
    return Settings.of({ read, save });
  }),
);
export const readSettings = Effect.gen(function* () {
  return yield* (yield* Settings).read();
}).pipe(Effect.provide(settingsLayer));
export const saveSettings = (change: Preferences) =>
  Effect.gen(function* () {
    yield* (yield* Settings).save(change);
  }).pipe(Effect.provide(settingsLayer));
