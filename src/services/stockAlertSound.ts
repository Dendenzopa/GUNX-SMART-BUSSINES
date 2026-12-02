import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";

// Original 110 ms, low-volume 980 Hz alert tone. Decoded locally; no network or microphone access.
const LOW_STOCK_ALERT_WAV_BASE64 = "UklGRpQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YXADAACAgIGBgH17fH+Dh4aBenZ2fYaMjIR5cHB5hpGSiHlsanSGlZiOemljboSYn5R9Zl1ogJiimYFoXWV8laKchmxdYneRoZ6KcF5gc42goI50YF5viZ6hknhiXWuFm6KVfGVdaIGZo5mBaF1lfJWim4VrXWJ4kqGeiW9eYHSOoKCNc2BecIqeoZF3Yl1shpyilXxlXWiBmaKYgGhdZX2WopuEa11jeJKinolvXmB0jqCgjXNgX3CKnqGRd2JdbIacopV7ZF1pgpmimIBnXWZ9lqKbhGpdY3mTop2Ibl5hdY+gn4xyX19xi5+hkHZhXW2HnKKUe2RdaYKaopd/Z11mfpeimoNqXWN5k6KdiG5eYXWPoZ+Mcl9fcYufoZB2YV5th52ilHpkXWqDmqKXfmZdZn6XopqDal1kepSinYdtXmF2kKGfi3FfX3KMn6GPdWFeboidopN5Y11qg5qil35mXWd/l6KagmldZHuUopyHbV1hdpChn4txX19yjJ+gj3VhXm6InaKTeWNdaoSbopZ9Zl1nf5iimYJpXWR7laKchmxdYneRoZ6KcF9gc42goI50YF5viZ6iknhjXWuEm6KWfWVdaICYopmBaF1lfJWinIZsXWJ3kaGeinBeYHONoKCOdGBeb4meoZJ4Yl1rhZuilXxlXWiBmaOZgWhdZXyVopuFa11ieJKhnolvXmB0jqCgjXNgXnCKnqGRd2JdbIacopV8ZV1ogZmimIBoXWV9lqKbhGtdY3iSop6Jb15gdI6goI1zYF9wip6hkXdiXWyGnKKVe2RdaYKZoph/Z11mfZaim4RqXWN5k6KdiG5eYXWPoJ+Mcl9fcYufoZB2YV1th5yilHtkXWmCmqKXf2ddZn6XopqDal1jeZOinYhuXmF1j6GfjHJfX3GLn6GQdmFebYedopR6ZF1qg5qil35mXWZ+l6Kag2pdZHqUop2HbV5hdpChn4txYGByi56fjnZjYG+Hmp6RemdhbYOWnZN+amNrf5OblIJuZWp8j5mVhXJnanmLl5WHdWpqd4iUlIl5bGt1hZGUi3xvbHSCjpKMfnJuc3+MkYyBdW9zfomPjIJ3cXN8ho2LhHp0dHuEioqEfHZ1eoKIiYV+eHd6gYaIhX96eHuAhIaEgHx6e3+ChIOAfXx9f4GCgoB/fn5/gIGAgH9/";
let alertPlayer: AudioPlayer | null = null;
let playerPromise: Promise<AudioPlayer> | null = null;

async function getAlertPlayer(): Promise<AudioPlayer> {
  if (alertPlayer) return alertPlayer;
  if (!playerPromise) {
    playerPromise = (async () => {
      const directory = FileSystem.cacheDirectory;
      if (!directory) throw new Error("Audio cache is unavailable");
      const uri = directory + "gunx-low-stock-alert.wav";
      const existing = await FileSystem.getInfoAsync(uri);
      if (!existing.exists) {
        await FileSystem.writeAsStringAsync(uri, LOW_STOCK_ALERT_WAV_BASE64, {
          encoding: FileSystem.EncodingType.Base64,
        });
      }
      const player = createAudioPlayer({ uri });
      player.volume = 0.35;
      alertPlayer = player;
      return player;
    })().finally(() => {
      playerPromise = null;
    });
  }
  return playerPromise;
}

export async function playStockAlertSound(): Promise<void> {
  const player = await getAlertPlayer();
  await player.seekTo(0);
  player.play();
}

export function disposeStockAlertSound(): void {
  alertPlayer?.remove();
  alertPlayer = null;
  playerPromise = null;
}
