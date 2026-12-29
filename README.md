# Perch

Perch is a mobile-first web app that identifies birds from a song, a photo, or both.

- Sound: BirdNET+ V3.0, running in the browser
- Photo: Google AIY Birds V1, running in the browser
- Nearby species: BirdNET Geomodel, biased toward the listening location
- History stays on the device

No paid API keys are required. Audio and photos are analyzed on the phone.

## Run

```bash
npm install
npm run dev
```

The first start downloads the open models into `public/__cursor/assets/models`.

## Try it

Use the sample buttons for a Black-capped Chickadee or Blue Jay recording, or a Northern Cardinal, Blue Jay, or American Robin photo.

## Credits

- BirdNET+ V3.0 and Geomodel: Cornell Lab of Ornithology and collaborators, Apache-2.0
- Bird names and taxonomy: BirdNET+ Taxonomy, CC BY-SA 4.0
- Photo classifier: Google AIY Birds V1, Apache-2.0
- Sample recordings: excerpted from the BirdNET V3 example soundscape
- Sample photos: iNaturalist open data
