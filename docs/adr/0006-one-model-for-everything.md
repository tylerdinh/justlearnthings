# One model for everything

The learner chooses one model and one thinking level, and the whole app uses them. There used to be three slots (Main, Light, Vision), an override for each background agent, and a separate choice kept by every lesson. That asked for up to nine decisions before or during learning, and most people had no reason to make them differ.

The model has to read images, because the app reads handwriting, slides and its own screenshots. The menus list only models that do. Models from a custom endpoint stay listed, since an endpoint may not say.

The choice is saved where Main was (`models.strong`), so older settings need no conversion. Saved Light, Vision, per-agent and per-lesson choices are ignored.

## Considered options

- **Three slots with the same default** keeps a cheaper lane for people who want one, but also keeps every setting, error and check that comes with three.
- **One model, and a cheaper one picked by the app** for background work saves money, but the app would spend on a model nobody chose.

## Consequences

- Background work, such as building the graph, costs more on a strong model than it did on a light one.
- Someone who teaches with a text-only model can't add a second model for pictures. Typed work still runs, and anything that needs a picture says so.
- Changing the model inside a lesson changes it everywhere.
