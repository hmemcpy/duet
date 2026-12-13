import { Effect, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { friends, forget } from "./friends";
import { t } from "./language";
import { DisplayName } from "./protocol";
import { selectVideo, Selection } from "./selection";

// Keep pairing keys outside the renderer, including its message log.
export const contacts = () => friends().map(({ id, name }) => ({ id, name }));
const Contact = Schema.Struct({ id: Schema.String, name: DisplayName });
const actions = {
  Invite: { id: Schema.NullOr(Schema.String), video: Schema.Boolean },
  Join: {},
  Configure: {},
};
const HomeEvent = UiSchema.TaggedEnum(actions);
export const HomeMessage = UiSchema.TaggedEnum({
  ...actions,
  ClickedForget: { contact: Contact },
  UpdatedContacts: { people: Schema.Array(Contact) },
  ChangedName: { name: Schema.UndefinedOr(DisplayName) },
  Focused: {},
  CheckedVideo: { found: Schema.Boolean },
});
const CheckVideo = Command.make("CheckVideo", {}, () =>
  selectVideo.pipe(
    Effect.map((selection) =>
      HomeMessage.CheckedVideo({ found: Selection.$is("Found")(selection) }),
    ),
  ),
);
const Forget = Command.make(
  "Forget",
  { args: { contact: Contact } },
  ({ contact }) =>
    Effect.sync(() => {
      if (
        confirm(
          t(
            `Forget ${contact.name}? You’ll need a full exchange to add them again.`,
            `Забыть ${contact.name}? В следующий раз потребуется новое приглашение.`,
          ),
        )
      )
        forget(contact.id);
      return HomeMessage.UpdatedContacts({ people: contacts() });
    }),
);
const Initial = Schema.Struct({
  name: Schema.UndefinedOr(DisplayName),
  people: Schema.Array(Contact),
});
export const Home = Html.component({
  name: "Home",
  props: Initial,
  model: Schema.Struct({ ...Initial.fields, found: Schema.Boolean }),
  message: HomeMessage,
  events: HomeEvent,
}).make({
  init: ($) => ({ ...$.props, found: false }),
  update: {
    Invite: ($, { id, video }) => $.emit(HomeEvent.Invite({ id, video })),
    Join: ($) => $.emit(HomeEvent.Join()),
    Configure: ($) => $.emit(HomeEvent.Configure()),
    ChangedName: ($, { name }) => $.evolve({ name }),
    UpdatedContacts: ($, { people }) => $.evolve({ people }),
    ClickedForget: ($, { contact }) => $.run(Forget.make({ contact })),
    Focused: ($) => $.run(CheckVideo.make()),
    CheckedVideo: ($, { found }) => $.evolve({ found }),
  },
  view: (h, { name, people, found }) => {
    if (!name)
      return h.section
        .id("welcome")
        .children(
          h.h1(t("What should we call you?", "Как вас зовут?")),
          h.p(
            t(
              "Choose a name for watching together. Camera and microphone are optional.",
              "Выберите имя для просмотра вдвоём. Камера и микрофон не обязательны.",
            ),
          ),
          h.button
            .id("configure")
            .class("primary")
            .on("click", HomeMessage.Configure())
            .children(t("Set up Duet ↗", "Настроить Duet ↗")),
        );
    return h.section.id("intro").children(
      h.small.id("identity").children(t(`Hi, ${name}`, `Привет, ${name}`)),
      h.h1
        .id("title")
        .children(
          found
            ? t("Watch this together", "Смотрите вместе")
            : t("Open a video", "Откройте видео"),
        ),
      h.p
        .id("context")
        .children(
          found
            ? t(
                "Send your partner a private link for movie night.",
                "Отправьте любимому человеку личную ссылку на фильм.",
              )
            : t(
                "Open Duet on a video tab or invite your partner now.",
                "Откройте Duet на вкладке с видео или отправьте приглашение сейчас.",
              ),
        ),
      people.length > 0 &&
        h.section.id("friends").children(
          h.h3(t("Saved contacts", "Контакты")),
          h.div.id("people").children(
            ...people.map((contact) =>
              h.div
                .key(contact.id)
                .class("row")
                .children(
                  h.span(contact.name),
                  h.button
                    .class("link")
                    .on(
                      "click",
                      HomeMessage.Invite({ id: contact.id, video: false }),
                    )
                    .children(t("Invite", "Пригласить")),
                  h.button
                    .class("link")
                    .on("click", HomeMessage.ClickedForget({ contact }))
                    .children(t("Forget", "Забыть")),
                ),
            ),
          ),
        ),
      h.button
        .id("create")
        .class("primary")
        .on("click", HomeMessage.Invite({ id: null, video: found }))
        .children(
          found
            ? t("Use current tab", "Использовать текущую вкладку")
            : t("Invite your partner", "Пригласить на просмотр"),
        ),
      found &&
        h.button
          .id("withoutVideo")
          .class("link")
          .on("click", HomeMessage.Invite({ id: null, video: false }))
          .children(t("Invite without a video", "Пригласить без видео")),
      h.button
        .id("join")
        .on("click", HomeMessage.Join())
        .children(t("I have an invitation", "У меня есть приглашение")),
      people.length > 0 &&
        h.textarea
          .id("returnCode")
          .attr("rows", "1")
          .attr("aria-label", t("Friend invite", "Вставьте приглашение друга"))
          .attr(
            "placeholder",
            t("Paste a saved contact’s invite", "Вставьте приглашение друга"),
          ),
      h.aside(
        t(
          "Keep the panel open while watching. Closing it ends your time together.",
          "Закроете панель — совместный просмотр закончится.",
        ),
      ),
    );
  },
});
