import { initAudioPlayers } from "../modules/audio-player.js";
import { onContent } from "../modules/content-ready.js";

onContent(initAudioPlayers);
