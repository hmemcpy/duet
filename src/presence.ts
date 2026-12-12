import { Effect, FiberHandle } from "effect";
import { element as $ } from "./dom";
import { t } from "./language";
import type { Control } from "./protocol";

export const typing = Effect.fn("Presence.typing")(function* (
  send: (m: Control) => void,
  peer: () => string,
) {
  const idle = yield* FiberHandle.makeRuntime<never>();
  const expire = yield* FiberHandle.makeRuntime<never>();
  let last = -Infinity;
  function stop() {
    if (Number.isFinite(last)) send({ type: "typing", active: false });
    last = -Infinity;
  }
  function receive(active: boolean) {
    $("typing").textContent = active
      ? t(`${peer()} is typing…`, `${peer()} печатает…`)
      : "";
    expire(
      active
        ? Effect.sync(() => {
            $("typing").textContent = "";
          }).pipe(Effect.delay(4500))
        : Effect.void,
    );
  }
  return {
    update(active: boolean) {
      if (!active) return stop();
      idle(Effect.sync(stop).pipe(Effect.delay(2500)));
      if (performance.now() - last < 1200) return;
      last = performance.now();
      send({ type: "typing", active: true });
    },
    receive,
    stop,
    close() {
      stop();
      receive(false);
    },
  };
});
