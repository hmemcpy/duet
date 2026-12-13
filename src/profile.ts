import { Effect, Layer, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DisplayName } from "./protocol";
import { Settings, settingsLayer } from "./preferences";
import { t } from "./language";

const Message = UiSchema.TaggedEnum({
  Edited: { draft: Schema.String },
  Submitted: { close: Schema.Boolean },
  Saved: { name: DisplayName },
  Invalid: {},
  Failed: {},
});
class SaveName extends Command.Service<SaveName>()("Duet/SaveName", {
  args: { draft: Schema.String, close: Schema.Boolean },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const settings = yield* Settings;
      return ({ draft, close }) =>
        Schema.decodeUnknownEffect(DisplayName)(draft.trim()).pipe(
          Effect.tap((name) => settings.save({ name })),
          Effect.match({
            onFailure: (error) =>
              error._tag === "StorageError"
                ? Message.Failed()
                : Message.Invalid(),
            onSuccess: (name) => {
              if (close) window.close();
              return Message.Saved({ name });
            },
          }),
        );
    }),
  );
}
export const Profile = Html.component({
  name: "Profile",
  props: Schema.Struct({ initialName: Schema.String }),
  model: Schema.Struct({
    draft: Schema.String,
    status: Schema.Literals([
      "editing",
      "saving",
      "saved",
      "invalid",
      "failed",
    ]),
  }),
  message: Message,
})
  .make({
    init: ($) => ({ draft: $.props.initialName, status: "editing" }),
    update: {
      Edited: ($, { draft }) => $.evolve({ draft, status: "editing" }),
      Submitted: ($, { close }) =>
        $.model.status === "saving"
          ? $.model
          : $.evolve({ status: "saving" }).run(
              SaveName.make({ draft: $.model.draft, close }),
            ),
      Saved: ($, { name }) => $.evolve({ draft: name, status: "saved" }),
      Invalid: ($) => $.evolve({ status: "invalid" }),
      Failed: ($) => $.evolve({ status: "failed" }),
    },
    view: (h, { draft, status }) =>
      h.form
        .id("profile")
        .on(
          "submit",
          ({ fields }) =>
            Message.Submitted({ close: fields.action === "done" }),
          { preventDefault: true },
        )
        .children(
          h.h1(
            h.label
              .attr("for", "name")
              .children(t("What should we call you?", "Как вас зовут?")),
          ),
          h.p(
            t(
              "Only the person you watch with sees this name. No account needed.",
              "Это имя увидит только собеседник. Аккаунт не нужен.",
            ),
          ),
          h.div.class("row").children(
            h.input
              .id("name")
              .attr("required", "")
              .attr("maxlength", "32")
              .attr("autocomplete", "nickname")
              .attr("placeholder", t("Your name", "Ваше имя"))
              .attr("aria-describedby", "saved")
              .attr("aria-invalid", status === "invalid" ? "true" : "false")
              .attr("readonly", status === "saving" ? "" : undefined)
              .value(draft)
              .on("input", ({ value }) => Message.Edited({ draft: value })),
            h.button
              .class("primary")
              .disabled(status === "saving")
              .children(t("Save name", "Сохранить")),
          ),
          h.small
            .id("saved")
            .attr("role", "status")
            .children(
              {
                editing: "",
                saving: "",
                saved: t(
                  "Saved on this device. Open a video and click Duet in Chrome.",
                  "Сохранено на этом устройстве. Откройте видео и нажмите Duet в Chrome.",
                ),
                invalid: t(
                  "Enter a name up to 32 characters.",
                  "Введите имя до 32 символов.",
                ),
                failed: t(
                  "Could not save. Try again.",
                  "Не удалось сохранить. Повторите.",
                ),
              }[status],
            ),
        ),
  })
  .pipe(Component.provide(SaveName.layer.pipe(Layer.provide(settingsLayer))));
