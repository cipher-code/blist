BList tutorial film source

Three fictional-data interface animations, 1920×1080 with cursor motion and progressive typing. Voiceovers were created in ElevenLabs using Maksim (RU), Brady J (EN) and Erez (HE). Final MP4 files and voiceovers remain in the ignored outputs/tutorial folder. The films are published on the Moventis YouTube channel; exact IDs are in lib/tutorial-videos.ts.

For a new render copy these three source files into outputs/tutorial, provide voice-ru.mp3, voice-en.mp3 and voice-he.mp3, run node outputs/tutorial/server.mjs, open the printed local URL and use Export video for each language. The browser downloads a WebM containing the canvas and voiceover; transcode to H.264/AAC MP4 with faststart before upload. No production records or credentials are used in the animation.

Branded update: brand-intro.py renders a Moventis-style animated title card for each language, based on the supplied Moventis logo and an existing Moventis lesson. mix-branded.py overlays it on the introduction and mixes the original ElevenLabs voice with the new instrumental Reliable Move (ElevenLabs Music, two minutes). Music is normalised separately and ducked under speech; voice timing is preserved. The WAV and final files stay in outputs/tutorial.
