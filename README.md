# I2ST Angular design preview

[Open the sample dashboard](https://ed-at-di.github.io/I2ST_UI-design-changes/#/home)

Work in progress for design feedback. Publishing a change here does not approve it for implementation.

Run `npm ci` and `npm run dev` for the local preview on http://localhost:4210.
The preview uses a fictional instructor and three sample calls. Edit
`scripts/design-data.js` to change the examples. Use fictional information only.
Speech, AI generation, persistent saves and scoring are unavailable.

Push to main to publish the demo through GitHub Actions. The Pages build uses
`npm run build:demo` and serves the static dist folder. The sample data script
handles API calls in the browser. The original connected build commands
(`npm start` and `npm run build`) are separate and require backend services.
