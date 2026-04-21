import OBR from "@owlbear-rodeo/sdk";

const ID = "com.gmhandraise.app";
const TOOL_ID = `${ID}/tool`;
const CHANNEL_ID = `${ID}/raise-hand`;

const CLICK_GUARD_MS = 1000;
let clickLockedUntil = 0;

type RaiseHandMessage = {
  playerId: string;
  playerName: string;
};

async function playPing() {
  try {
    const audio = new Audio("/ping.mp3");
    audio.volume = 0.8;
    await audio.play();
  } catch (e) {
    console.warn("Audio blocked:", e);
  }
}

function isClickLocked() {
  return Date.now() < clickLockedUntil;
}

async function sendRaiseHand() {
  if (isClickLocked()) {
    return;
  }

  clickLockedUntil = Date.now() + CLICK_GUARD_MS;

  const playerId = OBR.player.id;
  const playerName = await OBR.player.getName();

  await OBR.broadcast.sendMessage(
    CHANNEL_ID,
    { playerId, playerName },
    { destination: "ALL" },
  );
}

OBR.onReady(async () => {
  try {
    await OBR.tool.remove(TOOL_ID).catch(() => {});

    await OBR.tool.create({
      id: TOOL_ID,
      icons: [
        {
          icon: "/hand.svg",
          label: "Подать знак",
        },
      ],
      onClick: async () => {
        await sendRaiseHand();
        return false;
      },
    });
  } catch (error) {
    console.error("Tool create error:", error);
    await OBR.notification.show("Ошибка создания кнопки", "ERROR");
  }

  OBR.broadcast.onMessage(CHANNEL_ID, async (event) => {
    const data = event.data as RaiseHandMessage;
    if (!data?.playerName) return;

    await OBR.notification.show(`${data.playerName} — Заявка!`, "SUCCESS");

    await playPing();
  });
});
