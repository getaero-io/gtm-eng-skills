# ElevenLabs

The integration requires your ElevenLabs API key. Synthesis consumes the connected account's credits; Deepline does not bill for these calls.

Voice discovery searches the voices available to that account. Voice lookup reads one known voice ID. Model discovery lists model IDs and text-to-speech capabilities. These three operations read metadata without generating audio.

Speech synthesis accepts text and a voice ID. Dialogue synthesis accepts a list of text/voice-ID inputs. Both return JSON containing base64 audio and character timestamps; dialogue also includes voice segments. Synthesis can create generation history. Format, model, voice access and retention options depend on the connected account's entitlements.

Streaming audio, binary downloads, uploads, voice cloning, account administration and agent management are outside this integration.
