import { Context, Data, Effect, Layer, Schema } from "effect";
import { findVideo } from "./video";

type Selection = Data.TaggedEnum<{
  Found: { readonly target: chrome.scripting.InjectionTarget };
  Missing: {};
  Unavailable: {};
}>;
export const Selection = Data.taggedEnum<Selection>();
class TabError extends Schema.TaggedError<TabError>()("TabError", {}) {}
export class Videos extends Context.Service<
  Videos,
  {
    readonly select: (id?: number) => Effect.Effect<Selection>;
  }
>()("Duet/Videos") {}
const browser = Layer.effect(
  Videos,
  Effect.gen(function* () {
    const query = Effect.fn("Videos.query")(function* (id?: number) {
      const [tab] =
        id !== undefined
          ? [{ id }]
          : yield* Effect.tryPromise({
              try: () =>
                chrome.tabs.query({ active: true, currentWindow: true }),
              catch: () => new TabError(),
            });
      const tabId = tab?.id;
      if (tabId === undefined) return Selection.Unavailable();
      const frames = yield* Effect.tryPromise({
        try: () => chrome.webNavigation.getAllFrames({ tabId }),
        catch: () => new TabError(),
      });
      const main = frames?.find((f) => f.frameId === 0);
      if (!frames || !main || !/^https?:/.test(main.url))
        return Selection.Unavailable();
      let best = 0,
        winner: chrome.scripting.InjectionTarget | undefined;
      for (const frame of frames) {
        if (frame.errorOccurred || !/^(https?|blob|about):/.test(frame.url))
          continue;
        const target = { tabId, documentIds: [frame.documentId] };
        const result = yield* Effect.tryPromise(() =>
          chrome.scripting.executeScript({ target, func: findVideo }),
        ).pipe(Effect.option);
        if (result._tag === "None") continue;
        const score = result.value[0]?.result?.score ?? 0;
        if (score > best) {
          best = score;
          winner = target;
        }
      }
      return winner ? Selection.Found({ target: winner }) : Selection.Missing();
    });
    const select = Effect.fn("Videos.select")((id?: number) =>
      query(id).pipe(
        Effect.catchTag("TabError", () =>
          Effect.succeed(Selection.Unavailable()),
        ),
      ),
    );
    return Videos.of({ select });
  }),
);
export const videoInTab = (id?: number) =>
  Effect.gen(function* () {
    return yield* (yield* Videos).select(id);
  }).pipe(Effect.provide(browser));

export const selectVideo = videoInTab();
