const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 20000,
  pingTimeout: 20000
});

const PORT = process.env.PORT || 3000;
app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

/* =========================================================================
   CONSTANTS & MODES
   ========================================================================= */
const LIGHT_COLORS = ['red', 'blue', 'green', 'yellow'];
const DARK_COLORS = ['pink', 'teal', 'orange', 'purple'];
const MAX_ROOM_PLAYERS = 10;

const MODE_DEFAULTS = {
  classic:  { name: 'Classic Ano',        hr: { stackPlus2: false, stackPlus4: false, sevenZero: false, drawUntilPlayable: false, jumpIn: false, strictWild4: true } },
  no_mercy: { name: "Show 'Em No Mercy",  hr: { stackPlus2: true,  stackPlus4: true,  sevenZero: true,  drawUntilPlayable: false, jumpIn: false, strictWild4: false } },
  flip:     { name: 'Ano Flip!',          hr: { stackPlus2: false, stackPlus4: false, sevenZero: false, drawUntilPlayable: false, jumpIn: false, strictWild4: false } },
  liars:    { name: "Liar's Ano",         hr: { stackPlus2: false, stackPlus4: false, sevenZero: false, drawUntilPlayable: false, jumpIn: false, strictWild4: false } },
  all_wild: { name: 'Ano All Wild',       hr: { stackPlus2: true,  stackPlus4: true,  sevenZero: false, drawUntilPlayable: false, jumpIn: false, strictWild4: false } },
  teams:    { name: 'Ano Teams (2v2)',    hr: { stackPlus2: false, stackPlus4: false, sevenZero: false, drawUntilPlayable: false, jumpIn: false, strictWild4: false }, fixedPlayers: 4 },
  flex:     { name: 'Ano Flex!',          hr: { stackPlus2: false, stackPlus4: false, sevenZero: false, drawUntilPlayable: false, jumpIn: false, strictWild4: false } },
  duo:      { name: 'Ano Duo (2P)',       hr: { stackPlus2: true,  stackPlus4: false, sevenZero: false, drawUntilPlayable: false, jumpIn: false, strictWild4: false }, fixedPlayers: 2 },
  attack:   { name: 'Ano Attack!',        hr: { stackPlus2: true,  stackPlus4: true,  sevenZero: false, drawUntilPlayable: false, jumpIn: false, strictWild4: false } }
};

const rooms = new Map();
let globalCardUid = 1;

function cleanName(raw, fallback = 'Player') {
  const s = String(raw || '').replace(/[<>"'&]/g, '').trim().slice(0, 16);
  return s || fallback;
}

function genRoomCode() {
  let code = '';
  do {
    code = 'ANO-' + Math.floor(1000 + Math.random() * 9000);
  } while (rooms.has(code));
  return code;
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function makeCard(color, value, extra = {}) {
  return { uid: globalCardUid++, color, value: String(value), ...extra };
}

function buildSingleDeck(modeId) {
  const deck = [];
  if (modeId === 'all_wild') {
    for (let i = 0; i < 42; i++) deck.push(makeCard('wild', 'WILD'));
    for (let i = 0; i < 8; i++) deck.push(makeCard('wild', 'SKIP'));
    for (let i = 0; i < 6; i++) deck.push(makeCard('wild', '2xSKIP'));
    for (let i = 0; i < 8; i++) deck.push(makeCard('wild', 'REV'));
    for (let i = 0; i < 8; i++) deck.push(makeCard('wild', '+2'));
    for (let i = 0; i < 4; i++) deck.push(makeCard('wild', '+4'));
    for (let i = 0; i < 6; i++) deck.push(makeCard('wild', 'TARGET+2'));
    for (let i = 0; i < 6; i++) deck.push(makeCard('wild', 'SWAP'));
    return deck;
  }

  if (modeId === 'flip') {
    const lightPool = [];
    const darkPool = [];
    for (const c of LIGHT_COLORS) {
      for (let n = 1; n <= 9; n++) { lightPool.push({ color: c, value: String(n) }); lightPool.push({ color: c, value: String(n) }); }
      for (let k = 0; k < 2; k++) {
        lightPool.push({ color: c, value: '+1' });
        lightPool.push({ color: c, value: 'SKIP' });
        lightPool.push({ color: c, value: 'REV' });
        lightPool.push({ color: c, value: 'FLIP' });
      }
    }
    for (let i = 0; i < 4; i++) {
      lightPool.push({ color: 'wild', value: 'WILD' });
      lightPool.push({ color: 'wild', value: '+2' });
    }
    for (const c of DARK_COLORS) {
      for (let n = 1; n <= 9; n++) { darkPool.push({ color: c, value: String(n) }); darkPool.push({ color: c, value: String(n) }); }
      for (let k = 0; k < 2; k++) {
        darkPool.push({ color: c, value: '+5' });
        darkPool.push({ color: c, value: 'SKIP_ALL' });
        darkPool.push({ color: c, value: 'REV' });
        darkPool.push({ color: c, value: 'FLIP' });
      }
    }
    for (let i = 0; i < 4; i++) {
      darkPool.push({ color: 'wild', value: 'WILD' });
      darkPool.push({ color: 'wild', value: 'DRAW_COLOR' });
    }
    const shDark = shuffle(darkPool);
    const shLight = shuffle(lightPool);
    for (let i = 0; i < shLight.length; i++) {
      deck.push(makeCard(shLight[i].color, shLight[i].value, { light: shLight[i], dark: shDark[i % shDark.length] }));
    }
    return deck;
  }

  for (const c of LIGHT_COLORS) {
    deck.push(makeCard(c, '0'));
    for (let n = 1; n <= 9; n++) {
      const isLiar1 = modeId === 'liars' && (n === 3 || n === 6 || n === 9);
      const flexCol = modeId === 'flex' && (n % 2 === 0) ? LIGHT_COLORS[(LIGHT_COLORS.indexOf(c) + 1) % 4] : null;
      deck.push(makeCard(c, String(n), { isLiar: isLiar1, flexColor: flexCol }));
      deck.push(makeCard(c, String(n), { isLiar: false, flexColor: null }));
    }
    for (let k = 0; k < 2; k++) {
      deck.push(makeCard(c, 'SKIP', { isLiar: modeId === 'liars' && k === 0 }));
      deck.push(makeCard(c, 'REV', { isLiar: modeId === 'liars' && k === 0 }));
      if (modeId === 'attack') deck.push(makeCard(c, 'HIT2'));
      else deck.push(makeCard(c, '+2', { isLiar: modeId === 'liars' && k === 0 }));
    }
    if (modeId === 'no_mercy') {
      deck.push(makeCard(c, '+4'));
      deck.push(makeCard(c, 'SKIP_ALL'));
      deck.push(makeCard(c, 'DISCARD_ALL'));
    }
    if (modeId === 'attack') deck.push(makeCard(c, 'DISCARD_ALL'));
    if (modeId === 'teams') deck.push(makeCard(c, 'PASS'));
    if (modeId === 'flex') deck.push(makeCard(c, 'PWR_FLIP'));
  }

  for (let i = 0; i < 4; i++) {
    deck.push(makeCard('wild', 'WILD', { isLiar: modeId === 'liars' && i < 2 }));
    if (modeId === 'attack') deck.push(makeCard('wild', 'HIT4'));
    else deck.push(makeCard('wild', '+4'));
  }
  if (modeId === 'no_mercy') {
    for (let i = 0; i < 4; i++) deck.push(makeCard('wild', 'REV+4'));
    for (let i = 0; i < 4; i++) deck.push(makeCard('wild', '+6'));
    for (let i = 0; i < 2; i++) deck.push(makeCard('wild', '+10'));
  }
  return deck;
}

function buildDeck(modeId, numPlayers, cardsEach) {
  let deck = buildSingleDeck(modeId);
  while (numPlayers * cardsEach + 35 > deck.length) {
    deck = deck.concat(buildSingleDeck(modeId));
  }
  return shuffle(deck);
}

function getCardFace(modeId, card, side = 'light') {
  if (modeId === 'flip' && card.light && card.dark) {
    return side === 'dark' ? card.dark : card.light;
  }
  return { color: card.color, value: card.value };
}

function getDrawValue(val) {
  if (val === '+1') return 1;
  if (val === '+2' || val === 'HIT2') return 2;
  if (val === '+4' || val === 'REV+4' || val === 'HIT4') return 4;
  if (val === '+5') return 5;
  if (val === '+6') return 6;
  if (val === '+10') return 10;
  return 0;
}

/* =========================================================================
   ROOM & GAME ENGINE HELPERS
   ========================================================================= */
function createRoomObject(hostSocketId, hostToken, hostName, settings = {}) {
  const modeId = MODE_DEFAULTS[settings.modeId] ? settings.modeId : 'classic';
  const code = genRoomCode();
  const room = {
    code,
    hostToken,
    status: 'lobby', // 'lobby' | 'playing' | 'finished'
    settings: {
      modeId,
      startingCards: Math.max(3, Math.min(15, Number(settings.startingCards) || 7)),
      houseRules: { ...MODE_DEFAULTS[modeId].hr, ...(settings.houseRules || {}) },
      fillBots: settings.fillBots !== false,
      targetPlayers: Math.max(2, Math.min(MAX_ROOM_PLAYERS, Number(settings.targetPlayers) || 4))
    },
    players: [
      {
        token: hostToken,
        socketId: hostSocketId,
        name: cleanName(hostName, 'Host'),
        isBot: false,
        connected: true,
        team: 'A',
        hand: [],
        eliminated: false,
        calledAno: false,
        flexReady: true
      }
    ],
    game: null,
    botTimer: null,
    lastActivity: Date.now()
  };
  rooms.set(code, room);
  return room;
}

function validateMove(room, playerIdx, card) {
  const G = room.game;
  if (!G || room.status !== 'playing') {
    return { ok: false, title: 'Match Not Active', reason: 'Wait for the host to start the match.' };
  }

  const face = getCardFace(G.modeId, card, G.flipSide);
  const topCard = G.discard[G.discard.length - 1];
  const topFace = getCardFace(G.modeId, topCard, G.flipSide);

  if (playerIdx !== G.currentPlayer) {
    const isExact = face.color !== 'wild' && face.color === topFace.color && face.value === topFace.value;
    if (isExact && G.houseRules.jumpIn && G.pendingDraw === 0) return { ok: true, isJumpIn: true };
    if (isExact && !G.houseRules.jumpIn) {
      return {
        ok: false,
        title: 'Official Rule — Jump-In Is OFF',
        reason: `You hold an exact match (${face.color.toUpperCase()} ${face.value}), but Jump-In is OFF. Wait for ${room.players[G.currentPlayer].name}'s turn!`,
        toggleKey: 'jumpIn',
        toggleLabel: 'Enable Jump-In'
      };
    }
    return { ok: false, title: 'Wait For Your Turn', reason: `It is currently ${room.players[G.currentPlayer].name}'s turn.` };
  }

  const cardDraw = getDrawValue(face.value);
  const player = room.players[playerIdx];

  if (G.pendingDraw > 0) {
    const minStack = G.pendingDrawMin;
    if (cardDraw === 0) {
      return {
        ok: false,
        title: `Draw Penalty Active (+${G.pendingDraw})`,
        reason: `You are facing a +${G.pendingDraw} draw penalty! Click the Draw Pile to take ${G.pendingDraw} cards${(G.houseRules.stackPlus2 || G.houseRules.stackPlus4) ? ' (or stack an eligible draw card)' : ''}.`
      };
    }
    if (minStack === 2 && cardDraw === 2 && !G.houseRules.stackPlus2) {
      return {
        ok: false,
        title: 'Official Rule — No +2 Stacking!',
        reason: `Under official rules, you CANNOT stack ${face.value} on top of +2. Draw ${G.pendingDraw} cards or ask the host to enable "+2 Stacking".`,
        toggleKey: 'stackPlus2',
        toggleLabel: 'Enable +2 Stacking'
      };
    }
    if (cardDraw >= 4 && !G.houseRules.stackPlus4) {
      return {
        ok: false,
        title: 'Official Rule — No +4 Stacking!',
        reason: `Under official rules, you CANNOT stack ${face.value} onto a draw penalty! Draw ${G.pendingDraw} cards or enable "+4 / High-Draw Stacking".`,
        toggleKey: 'stackPlus4',
        toggleLabel: 'Enable +4 Stacking'
      };
    }
    if (cardDraw < minStack) {
      return {
        ok: false,
        title: 'Stacking Rule — Equal or Higher Only!',
        reason: `You cannot stack a lower draw card (${face.value}) onto +${minStack}. Play +${minStack} or higher, or take the +${G.pendingDraw} penalty.`
      };
    }
    return { ok: true };
  }

  if (G.modeId === 'all_wild') return { ok: true };
  if (G.modeId === 'liars' && card.isLiar) return { ok: true, isLiarCard: true };
  if (face.color === 'wild') return { ok: true };
  if (face.color === G.activeColor || face.value === topFace.value) return { ok: true };

  if (G.modeId === 'flex' && card.flexColor && card.flexColor === G.activeColor) {
    if (player.flexReady) return { ok: true, usedFlex: true };
    return {
      ok: false,
      title: 'Flex Power Token Exhausted!',
      reason: `Your Flex Power Token is USED (Red), so you can't use this card's secondary ${card.flexColor.toUpperCase()} color until tokens reset.`
    };
  }

  return {
    ok: false,
    title: 'Color or Symbol Match Required',
    reason: `Your ${face.color.toUpperCase()} ${face.value} does not match the active color (${G.activeColor.toUpperCase()}) or top symbol (${topFace.value}).`
  };
}

function broadcastRoomState(room) {
  room.lastActivity = Date.now();
  const G = room.game;

  room.players.forEach((viewer, viewerIdx) => {
    if (viewer.isBot || !viewer.socketId) return;
    const sock = io.sockets.sockets.get(viewer.socketId);
    if (!sock) return;

    const payload = {
      code: room.code,
      status: room.status,
      isHost: viewer.token === room.hostToken,
      myIdx: viewerIdx,
      settings: room.settings,
      players: room.players.map((p, i) => ({
        idx: i,
        name: p.name,
        isBot: p.isBot,
        connected: p.connected,
        isHost: p.token === room.hostToken,
        team: p.team,
        cardCount: p.hand.length,
        eliminated: p.eliminated,
        calledAno: p.calledAno,
        flexReady: p.flexReady
      })),
      myHand: viewer.hand,
      game: G ? {
        modeId: G.modeId,
        modeName: MODE_DEFAULTS[G.modeId].name,
        houseRules: G.houseRules,
        topCard: G.discard[G.discard.length - 1],
        deckCount: G.deck.length,
        currentPlayer: G.currentPlayer,
        direction: G.direction,
        activeColor: G.activeColor,
        flipSide: G.flipSide,
        pendingDraw: G.pendingDraw,
        pendingDrawMin: G.pendingDrawMin,
        duoTrack: G.duoTrack,
        hasDrawnThisTurn: G.hasDrawnThisTurn,
        pendingChallenge: G.pendingChallenge ? {
          type: G.pendingChallenge.type,
          actorIdx: G.pendingChallenge.actorIdx,
          targetIdx: G.pendingChallenge.targetIdx,
          title: G.pendingChallenge.title,
          desc: G.pendingChallenge.desc
        } : null,
        winnerIdx: G.winnerIdx,
        winnerSubtitle: G.winnerSubtitle,
        log: G.log
      } : null
    };

    sock.emit('room:state', payload);
  });
}

function refillDeck(G, roomCode) {
  if (G.deck.length > 0 || G.discard.length <= 1) return;
  const top = G.discard.pop();
  G.deck = shuffle(G.discard);
  if (roomCode) io.to(roomCode).emit('game:deckShuffled');
  G.discard = [top];
}

function drawForPlayer(room, playerIdx, count) {
  const G = room.game;
  const p = room.players[playerIdx];
  const drawn = [];
  for (let i = 0; i < count; i++) {
    refillDeck(G, room.code);
    if (G.deck.length === 0) break;
    const c = G.deck.pop();
    p.hand.push(c);
    drawn.push(c);
  }
  p.calledAno = false;
  if (G.modeId === 'no_mercy' && !p.eliminated && p.hand.length >= 25) {
    p.eliminated = true;
    G.log = `💀 MERCY RULE! ${p.name} hit ${p.hand.length} cards and is ELIMINATED!`;
    const alive = room.players.filter(x => !x.eliminated);
    if (alive.length === 1) {
      finishGame(room, room.players.indexOf(alive[0]), 'Last player standing via the 25-Card Mercy Rule!');
    }
  }
  return drawn;
}

function nextActiveIdx(room, fromIdx, steps = 1) {
  const G = room.game;
  const n = room.players.length;
  let idx = fromIdx;
  let moved = 0;
  let guard = 0;
  while (moved < steps && guard < 30) {
    idx = (idx + G.direction + n) % n;
    const p = room.players[idx];
    if (!p.eliminated && !(G.modeId === 'teams' && p.hand.length === 0)) moved++;
    guard++;
  }
  return idx;
}

function checkWin(room, playerIdx) {
  const G = room.game;
  const p = room.players[playerIdx];
  if (p.hand.length > 0) return false;

  if (G.modeId === 'teams') {
    const mates = room.players.filter(x => x.team === p.team);
    if (mates.every(x => x.hand.length === 0)) {
      finishGame(room, playerIdx, `Team ${p.team} (${mates.map(m => m.name).join(' & ')}) emptied both hands!`);
      return true;
    }
    G.log = `🎉 ${p.name} is out! Cheering on their Team ${p.team} partner!`;
    return false;
  }

  finishGame(room, playerIdx, `${p.name} emptied their hand and won ${MODE_DEFAULTS[G.modeId].name}!`);
  return true;
}

function finishGame(room, winnerIdx, subtitle) {
  clearTimeout(room.botTimer);
  room.status = 'finished';
  room.game.winnerIdx = winnerIdx;
  room.game.winnerSubtitle = subtitle;
  broadcastRoomState(room);
}

function startGameInRoom(room) {
  clearTimeout(room.botTimer);
  const modeDef = MODE_DEFAULTS[room.settings.modeId] || MODE_DEFAULTS.classic;

  // Strip old bots before rebuilding seat list
  room.players = room.players.filter(p => !p.isBot);
  const desiredCount = modeDef.fixedPlayers || Math.max(room.players.length, room.settings.fillBots ? room.settings.targetPlayers : 2);

  while (room.players.length < desiredCount && room.players.length < MAX_ROOM_PLAYERS) {
    const botNum = room.players.length;
    room.players.push({
      token: 'bot-' + botNum + '-' + Date.now(),
      socketId: null,
      name: `Bot ${botNum}`,
      isBot: true,
      connected: true,
      team: room.players.length % 2 === 0 ? 'A' : 'B',
      hand: [],
      eliminated: false,
      calledAno: false,
      flexReady: true
    });
  }
  if (modeDef.fixedPlayers && room.players.length > modeDef.fixedPlayers) {
    room.players = room.players.slice(0, modeDef.fixedPlayers);
  }

  const deck = buildDeck(room.settings.modeId, room.players.length, room.settings.startingCards);
  room.players.forEach((p, i) => {
    p.team = i % 2 === 0 ? 'A' : 'B';
    p.hand = [];
    p.eliminated = false;
    p.calledAno = false;
    p.flexReady = true;
    for (let c = 0; c < room.settings.startingCards; c++) p.hand.push(deck.pop());
  });

  let firstCard = deck.pop();
  if (room.settings.modeId !== 'all_wild') {
    let guard = 0;
    while ((firstCard.color === 'wild' || getDrawValue(firstCard.value) > 0 || firstCard.isLiar) && guard < 30) {
      deck.unshift(firstCard);
      firstCard = deck.pop();
      guard++;
    }
  }
  const firstFace = getCardFace(room.settings.modeId, firstCard, 'light');
  room.status = 'playing';
  room.game = {
    modeId: room.settings.modeId,
    houseRules: { ...room.settings.houseRules },
    deck,
    discard: [firstCard],
    currentPlayer: 0,
    direction: 1,
    activeColor: firstFace.color === 'wild' ? LIGHT_COLORS[0] : firstFace.color,
    flipSide: 'light',
    pendingDraw: 0,
    pendingDrawMin: 0,
    duoTrack: 0,
    hasDrawnThisTurn: false,
    pendingChallenge: null,
    winnerIdx: null,
    winnerSubtitle: '',
    log: `Match started! ${room.players[0].name} goes first (${room.settings.startingCards} cards each).`
  };

  broadcastRoomState(room);
  scheduleBotIfNeeded(room);
}

function executeCardPlay(room, playerIdx, card, { chosenColor, targetIdx, liarBluff } = {}) {
  const G = room.game;
  const p = room.players[playerIdx];
  const face = getCardFace(G.modeId, card, G.flipSide);
  const topBefore = getCardFace(G.modeId, G.discard[G.discard.length - 1], G.flipSide);
  const hadMatchBeforeWild4 = face.value === '+4' && p.hand.some(c => c.uid !== card.uid && getCardFace(G.modeId, c, G.flipSide).color === G.activeColor);

  p.hand = p.hand.filter(c => c.uid !== card.uid);
  G.discard.push(card);
  G.hasDrawnThisTurn = false;

  io.to(room.code).emit('game:cardPlayed', {
    playerIdx,
    card,
    side: G.flipSide,
    chosenColor: face.color === 'wild' ? (chosenColor || G.activeColor) : face.color,
    nextIdx: nextActiveIdx(room, playerIdx, 1),
    nextIdx2: nextActiveIdx(room, playerIdx, 2),
    direction: G.direction,
    pendingDraw: G.pendingDraw
  });

  let anoPenalty = '';
  if (p.hand.length === 1 && !p.isBot && !p.calledAno) {
    drawForPlayer(room, playerIdx, 2);
    anoPenalty = ' (Forgot SHOUT ANO! +2)';
    const sock = io.sockets.sockets.get(p.socketId);
    if (sock) {
      sock.emit('game:coach', {
        title: 'Forgot to Shout ANO!',
        reason: 'You dropped to 1 card without pressing SHOUT ANO! Official penalty: draw 2 cards.'
      });
    }
  } else if (p.hand.length === 1 && p.isBot) {
    p.calledAno = true;
  }

  const palette = (G.modeId === 'flip' && G.flipSide === 'dark') ? DARK_COLORS : LIGHT_COLORS;
  if (face.color === 'wild') {
    G.activeColor = palette.includes(chosenColor) ? chosenColor : palette[0];
  } else {
    G.activeColor = face.color;
  }

  if (checkWin(room, playerIdx)) return;

  // Liar's Card challenge flow
  if (G.modeId === 'liars' && card.isLiar) {
    const nextIdx = nextActiveIdx(room, playerIdx, 1);
    const isBluff = !!liarBluff;
    const claimed = isBluff ? `${G.activeColor.toUpperCase()} ${topBefore.value}` : `${face.color.toUpperCase()} ${face.value}`;
    G.log = `🎭 ${p.name} played a LIAR'S CARD claiming "${claimed}"!`;
    if (!room.players[nextIdx].isBot) {
      G.pendingChallenge = {
        type: 'liar',
        actorIdx: playerIdx,
        targetIdx: nextIdx,
        isBluff,
        title: `Call Bluff on ${p.name}?`,
        desc: `${p.name} played a Liar's Card face down claiming "${claimed}". Caught liars draw +2; false accusers draw +2!`
      };
      broadcastRoomState(room);
      return;
    } else if (Math.random() < 0.35) {
      if (isBluff) {
        drawForPlayer(room, playerIdx, 2);
        G.log = `🚨 ${room.players[nextIdx].name} caught ${p.name} bluffing! ${p.name} draws +2.`;
      } else {
        drawForPlayer(room, nextIdx, 2);
        G.log = `😅 ${room.players[nextIdx].name} falsely accused ${p.name} and draws +2!`;
      }
    }
    G.currentPlayer = nextIdx;
    broadcastRoomState(room);
    scheduleBotIfNeeded(room);
    return;
  }

  // Duo momentum
  if (G.modeId === 'duo' && isNaN(Number(face.value))) {
    G.duoTrack += (playerIdx === 0 ? 1 : -1);
    if (Math.abs(G.duoTrack) >= 3) {
      const opp = 1 - playerIdx;
      drawForPlayer(room, opp, 2);
      G.duoTrack = 0;
      G.log = `⚡ DUO MOMENTUM MAXED! ${room.players[opp].name} draws +2 bonus cards!`;
    }
  }

  let steps = 1;
  const drawAmt = getDrawValue(face.value);

  if (face.value === 'FLIP') {
    G.flipSide = G.flipSide === 'light' ? 'dark' : 'light';
    const nf = getCardFace(G.modeId, card, G.flipSide);
    G.activeColor = nf.color === 'wild' ? (G.flipSide === 'dark' ? DARK_COLORS[0] : LIGHT_COLORS[0]) : nf.color;
    G.log = `🔄 ${p.name} played FLIP! Switched to ${G.flipSide.toUpperCase()} SIDE!${anoPenalty}`;
  } else if (face.value === 'PWR_FLIP') {
    room.players.forEach(pl => pl.flexReady = true);
    G.log = `⚡ ${p.name} played Power Flip! All Flex Tokens READY!${anoPenalty}`;
  } else if (face.value === 'DISCARD_ALL') {
    const dumped = p.hand.filter(c => getCardFace(G.modeId, c, G.flipSide).color === face.color);
    p.hand = p.hand.filter(c => getCardFace(G.modeId, c, G.flipSide).color !== face.color);
    dumped.forEach(c => G.discard.push(c));
    G.log = `💥 ${p.name} dumped ${dumped.length + 1} ${face.color.toUpperCase()} cards!${anoPenalty}`;
    if (checkWin(room, playerIdx)) return;
  } else if (face.value === 'SKIP_ALL') {
    G.log = `⛔ ${p.name} played SKIP EVERYONE and goes again!${anoPenalty}`;
    G.currentPlayer = playerIdx;
    broadcastRoomState(room);
    scheduleBotIfNeeded(room);
    return;
  } else if (face.value === 'SKIP') {
    steps = 2;
    G.log = `⊘ ${p.name} skipped the next player!${anoPenalty}`;
  } else if (face.value === '2xSKIP') {
    steps = room.players.filter(x => !x.eliminated).length === 2 ? 2 : 3;
    G.log = `⊘⊘ ${p.name} played DOUBLE SKIP!${anoPenalty}`;
  } else if (face.value === 'REV' || face.value === 'REV+4') {
    const alive = room.players.filter(x => !x.eliminated).length;
    if (alive === 2) {
      steps = 2;
      G.log = `⇄ ${p.name} played Reverse (Skip in 2P)!${anoPenalty}`;
    } else {
      G.direction *= -1;
      G.log = `⇄ ${p.name} reversed play direction!${anoPenalty}`;
    }
    if (face.value === 'REV+4') {
      G.pendingDraw += 4;
      G.pendingDrawMin = Math.max(G.pendingDrawMin, 4);
      steps = 1;
    }
  } else if (face.value === 'DRAW_COLOR') {
    const victim = nextActiveIdx(room, playerIdx, 1);
    let pulled = 0;
    while (pulled < 12) {
      const res = drawForPlayer(room, victim, 1);
      pulled++;
      if (!res.length || getCardFace(G.modeId, res[0], G.flipSide).color === G.activeColor) break;
    }
    G.log = `🎨 ${p.name} played Wild Draw Color (${G.activeColor.toUpperCase()})! ${room.players[victim].name} drew ${pulled}!`;
    steps = 2;
  } else if (face.value === 'TARGET+2') {
    const t = pickValidTarget(room, playerIdx, targetIdx);
    drawForPlayer(room, t, 2);
    G.log = `🎯 ${p.name} targeted ${room.players[t].name} with +2!`;
  } else if (face.value === 'SWAP' || (face.value === '7' && G.houseRules.sevenZero)) {
    const t = pickValidTarget(room, playerIdx, targetIdx);
    const tmp = p.hand;
    p.hand = room.players[t].hand;
    room.players[t].hand = tmp;
    G.log = `🔁 ${p.name} swapped hands with ${room.players[t].name}!`;
  } else if (face.value === '0' && G.houseRules.sevenZero) {
    const alive = room.players.filter(x => !x.eliminated);
    const hands = alive.map(x => x.hand);
    for (let i = 0; i < alive.length; i++) {
      const from = G.direction === 1 ? (i - 1 + alive.length) % alive.length : (i + 1) % alive.length;
      alive[i].hand = hands[from];
    }
    G.log = `🌀 0-RULE! Everyone passed hands ${G.direction === 1 ? 'clockwise' : 'counter-clockwise'}!`;
  } else if (face.value === 'PASS' && G.modeId === 'teams') {
    const partner = room.players.find((x, i) => x.team === p.team && i !== playerIdx && x.hand.length > 0);
    if (partner && p.hand.length > 0) {
      partner.hand.push(p.hand.pop());
      G.log = `🤝 ${p.name} passed 1 card to ${partner.name}!`;
      if (checkWin(room, playerIdx)) return;
    }
  } else if (drawAmt > 0) {
    G.pendingDraw += drawAmt;
    G.pendingDrawMin = Math.max(G.pendingDrawMin, drawAmt);
    G.log = `🔥 ${p.name} played ${face.value}! Stack is now +${G.pendingDraw} (${G.activeColor.toUpperCase()}).${anoPenalty}`;

    const nextIdx = nextActiveIdx(room, playerIdx, 1);
    if (face.value === '+4' && G.houseRules.strictWild4 && !room.players[nextIdx].isBot) {
      G.currentPlayer = nextIdx;
      G.pendingChallenge = {
        type: 'wild4',
        actorIdx: playerIdx,
        targetIdx: nextIdx,
        hadMatchBeforeWild4,
        title: `Challenge ${p.name}'s Wild +4?`,
        desc: `Wild +4 is only legal if ${p.name} had no matching color. Catch them bluffing = they draw 4; if legal = you draw 6!`
      };
      broadcastRoomState(room);
      return;
    }
  } else {
    G.log = `${p.name} played ${face.color.toUpperCase()} ${face.value}.${anoPenalty}`;
  }

  G.currentPlayer = nextActiveIdx(room, playerIdx, steps);
  G.hasDrawnThisTurn = false;
  broadcastRoomState(room);
  scheduleBotIfNeeded(room);
}

function pickValidTarget(room, actorIdx, requestedIdx) {
  if (typeof requestedIdx === 'number' && room.players[requestedIdx] && requestedIdx !== actorIdx && !room.players[requestedIdx].eliminated) {
    return requestedIdx;
  }
  const cands = room.players.map((p, i) => ({ p, i })).filter(x => x.i !== actorIdx && !x.p.eliminated);
  cands.sort((a, b) => a.p.hand.length - b.p.hand.length);
  return cands[0] ? cands[0].i : 0;
}

function triggerLauncher(room, playerIdx, presses) {
  let total = 0;
  for (let i = 0; i < presses; i++) {
    if (Math.random() < 0.55) total += Math.floor(Math.random() * 3) + 2;
  }
  if (total > 0) drawForPlayer(room, playerIdx, total);
  return total;
}

function scheduleBotIfNeeded(room) {
  clearTimeout(room.botTimer);
  if (room.status !== 'playing' || !room.game || room.game.pendingChallenge) return;
  const cur = room.players[room.game.currentPlayer];
  if (!cur || !cur.isBot) return;

  room.botTimer = setTimeout(() => {
    if (room.status !== 'playing' || !room.game) return;
    const G = room.game;
    const idx = G.currentPlayer;
    const bot = room.players[idx];
    if (!bot || !bot.isBot) return;

    const valid = bot.hand.filter(c => validateMove(room, idx, c).ok);
    if (valid.length > 0) {
      valid.sort((a, b) => {
        const fa = getCardFace(G.modeId, a, G.flipSide);
        const fb = getCardFace(G.modeId, b, G.flipSide);
        if (fa.color === 'wild' && fb.color !== 'wild') return 1;
        if (fa.color !== 'wild' && fb.color === 'wild') return -1;
        return getDrawValue(fb.value) - getDrawValue(fa.value);
      });
      const chosen = valid[0];
      const face = getCardFace(G.modeId, chosen, G.flipSide);
      const palette = (G.modeId === 'flip' && G.flipSide === 'dark') ? DARK_COLORS : LIGHT_COLORS;
      const bestColor = palette[Math.floor(Math.random() * palette.length)];
      if (G.modeId === 'flex' && chosen.flexColor === G.activeColor && face.color !== G.activeColor) bot.flexReady = false;
      const topFace = getCardFace(G.modeId, G.discard[G.discard.length - 1], G.flipSide);
      const liarBluff = G.modeId === 'liars' && chosen.isLiar && !(face.color === 'wild' || face.color === G.activeColor || face.value === topFace.value);
      executeCardPlay(room, idx, chosen, { chosenColor: bestColor, liarBluff });
    } else {
      if (G.pendingDraw > 0) {
        if (G.modeId === 'attack') {
          const blasted = triggerLauncher(room, idx, G.pendingDraw);
          G.log = `💥 ${bot.name} pressed Launcher ${G.pendingDraw}x and got ${blasted} card(s)!`;
        } else {
          drawForPlayer(room, idx, G.pendingDraw);
          G.log = `${bot.name} drew ${G.pendingDraw} penalty cards.`;
        }
        G.pendingDraw = 0; G.pendingDrawMin = 0;
        G.currentPlayer = nextActiveIdx(room, idx, 1);
      } else if (G.modeId === 'attack') {
        const blasted = triggerLauncher(room, idx, 1);
        G.log = blasted === 0 ? `${bot.name} pressed Launcher — 0 cards!` : `💥 ${bot.name} got blasted with ${blasted} cards!`;
        G.currentPlayer = nextActiveIdx(room, idx, 1);
      } else {
        const drawn = drawForPlayer(room, idx, 1);
        if (drawn.length && validateMove(room, idx, drawn[0]).ok) {
          const f = getCardFace(G.modeId, drawn[0], G.flipSide);
          const palette = (G.modeId === 'flip' && G.flipSide === 'dark') ? DARK_COLORS : LIGHT_COLORS;
          executeCardPlay(room, idx, drawn[0], { chosenColor: f.color === 'wild' ? palette[0] : f.color });
          return;
        }
        G.log = `${bot.name} drew a card and passed.`;
        G.currentPlayer = nextActiveIdx(room, idx, 1);
      }
      broadcastRoomState(room);
      scheduleBotIfNeeded(room);
    }
  }, 900);
}

/* =========================================================================
   SOCKET.IO EVENTS
   ========================================================================= */
io.on('connection', (socket) => {
  let activeRoomCode = null;
  let activeToken = null;

  socket.on('room:create', ({ name, token, settings }, cb) => {
    const t = String(token || socket.id);
    const room = createRoomObject(socket.id, t, name, settings);
    activeRoomCode = room.code;
    activeToken = t;
    socket.join(room.code);
    if (cb) cb({ ok: true, code: room.code });
    broadcastRoomState(room);
  });

  socket.on('room:join', ({ code, name, token }, cb) => {
    const normCode = String(code || '').trim().toUpperCase();
    const room = rooms.get(normCode);
    if (!room) return cb && cb({ ok: false, error: `Room "${normCode}" not found.` });

    const t = String(token || socket.id);
    const existing = room.players.find(p => p.token === t);
    if (existing) {
      existing.socketId = socket.id;
      existing.connected = true;
      existing.name = cleanName(name, existing.name);
    } else {
      if (room.status !== 'lobby') return cb && cb({ ok: false, error: 'Match already in progress.' });
      if (room.players.length >= MAX_ROOM_PLAYERS) return cb && cb({ ok: false, error: 'Room is full (max 10 players).' });
      room.players.push({
        token: t,
        socketId: socket.id,
        name: cleanName(name, `Player ${room.players.length + 1}`),
        isBot: false,
        connected: true,
        team: room.players.length % 2 === 0 ? 'A' : 'B',
        hand: [],
        eliminated: false,
        calledAno: false,
        flexReady: true
      });
    }

    activeRoomCode = room.code;
    activeToken = t;
    socket.join(room.code);
    if (cb) cb({ ok: true, code: room.code });
    broadcastRoomState(room);
  });

  socket.on('room:updateSettings', (patch) => {
    const room = rooms.get(activeRoomCode);
    if (!room || room.hostToken !== activeToken) return;
    if (patch.modeId && MODE_DEFAULTS[patch.modeId]) {
      room.settings.modeId = patch.modeId;
      room.settings.houseRules = { ...MODE_DEFAULTS[patch.modeId].hr };
    }
    if (patch.startingCards) room.settings.startingCards = Math.max(3, Math.min(15, Number(patch.startingCards)));
    if (patch.targetPlayers) room.settings.targetPlayers = Math.max(2, Math.min(MAX_ROOM_PLAYERS, Number(patch.targetPlayers)));
    if (typeof patch.fillBots === 'boolean') room.settings.fillBots = patch.fillBots;
    if (patch.houseRules) {
      room.settings.houseRules = { ...room.settings.houseRules, ...patch.houseRules };
      if (room.game) room.game.houseRules = { ...room.settings.houseRules };
    }
    broadcastRoomState(room);
  });

  socket.on('room:start', () => {
    const room = rooms.get(activeRoomCode);
    if (!room || room.hostToken !== activeToken) return;
    startGameInRoom(room);
  });

  socket.on('game:playCard', ({ cardUid, chosenColor, targetIdx, liarBluff }) => {
    const room = rooms.get(activeRoomCode);
    if (!room || room.status !== 'playing' || !room.game || room.game.pendingChallenge) return;
    const pIdx = room.players.findIndex(p => p.token === activeToken);
    if (pIdx < 0) return;
    const card = room.players[pIdx].hand.find(c => c.uid === cardUid);
    if (!card) return;

    const check = validateMove(room, pIdx, card);
    if (!check.ok) {
      socket.emit('game:coach', {
        cardUid,
        title: check.title,
        reason: check.reason,
        toggleKey: room.hostToken === activeToken ? check.toggleKey : null,
        toggleLabel: check.toggleLabel
      });
      return;
    }

    if (check.isJumpIn) {
      room.game.currentPlayer = pIdx;
      room.game.log = `⚡ JUMP-IN! ${room.players[pIdx].name} interrupted!`;
    }
    if (check.usedFlex) room.players[pIdx].flexReady = false;
    executeCardPlay(room, pIdx, card, { chosenColor, targetIdx, liarBluff });
  });

  socket.on('game:draw', () => {
    const room = rooms.get(activeRoomCode);
    if (!room || room.status !== 'playing' || !room.game || room.game.pendingChallenge) return;
    const G = room.game;
    const pIdx = room.players.findIndex(p => p.token === activeToken);
    if (pIdx !== G.currentPlayer) {
      socket.emit('game:coach', { title: 'Wait For Your Turn', reason: `It is ${room.players[G.currentPlayer].name}'s turn.` });
      return;
    }

    const p = room.players[pIdx];
    if (G.pendingDraw > 0) {
      if (G.modeId === 'attack') {
        const blasted = triggerLauncher(room, pIdx, G.pendingDraw);
        G.log = `💥 ${p.name} pressed Launcher ${G.pendingDraw}x and got ${blasted} card(s)!`;
      } else {
        drawForPlayer(room, pIdx, G.pendingDraw);
        G.log = `😬 ${p.name} drew ${G.pendingDraw} penalty cards.`;
      }
      G.pendingDraw = 0; G.pendingDrawMin = 0;
      G.currentPlayer = nextActiveIdx(room, pIdx, 1);
      broadcastRoomState(room);
      scheduleBotIfNeeded(room);
      return;
    }

    if (G.modeId === 'attack') {
      const blasted = triggerLauncher(room, pIdx, 1);
      G.log = blasted === 0 ? `😮‍💨 Launcher stayed quiet for ${p.name}!` : `💥 ${p.name} got blasted with ${blasted} cards!`;
      G.currentPlayer = nextActiveIdx(room, pIdx, 1);
      broadcastRoomState(room);
      scheduleBotIfNeeded(room);
      return;
    }

    if (G.hasDrawnThisTurn && !G.houseRules.drawUntilPlayable) {
      socket.emit('game:coach', {
        title: 'Official Rule — Draw Only 1 Card!',
        reason: 'Under official rules, draw 1 card per turn. Play it if valid or click Pass Turn.',
        toggleKey: room.hostToken === activeToken ? 'drawUntilPlayable' : null,
        toggleLabel: 'Enable Draw Until Playable'
      });
      return;
    }

    if (G.houseRules.drawUntilPlayable) {
      let count = 0;
      let found = false;
      while (count < 12 && !found) {
        const res = drawForPlayer(room, pIdx, 1);
        count++;
        if (!res.length) break;
        if (validateMove(room, pIdx, res[0]).ok) found = true;
      }
      G.hasDrawnThisTurn = true;
      G.log = `${p.name} drew ${count} card(s) until finding a playable card!`;
      broadcastRoomState(room);
    } else {
      const res = drawForPlayer(room, pIdx, 1);
      G.hasDrawnThisTurn = true;
      if (res.length && validateMove(room, pIdx, res[0]).ok) {
        G.log = `${p.name} drew a playable card! Play it or click Pass Turn.`;
        broadcastRoomState(room);
      } else {
        G.log = `${p.name} drew 1 card and passed.`;
        G.currentPlayer = nextActiveIdx(room, pIdx, 1);
        G.hasDrawnThisTurn = false;
        broadcastRoomState(room);
        scheduleBotIfNeeded(room);
      }
    }
  });

  socket.on('game:pass', () => {
    const room = rooms.get(activeRoomCode);
    if (!room || !room.game || !room.game.hasDrawnThisTurn) return;
    const pIdx = room.players.findIndex(p => p.token === activeToken);
    if (pIdx !== room.game.currentPlayer) return;
    room.game.log = `${room.players[pIdx].name} passed their turn.`;
    room.game.hasDrawnThisTurn = false;
    room.game.currentPlayer = nextActiveIdx(room, pIdx, 1);
    broadcastRoomState(room);
    scheduleBotIfNeeded(room);
  });

  socket.on('game:shoutAno', () => {
    const room = rooms.get(activeRoomCode);
    if (!room || room.status !== 'playing') return;
    const pIdx = room.players.findIndex(p => p.token === activeToken);
    if (pIdx < 0) return;
    const p = room.players[pIdx];
    if (p.hand.length <= 2) {
      p.calledAno = true;
      room.game.log = `📣 ${p.name} shouted ANO!`;
      io.to(room.code).emit('game:emote', { playerIdx: pIdx, name: p.name, icon: '📣', label: 'ANO!' });
      broadcastRoomState(room);
    } else {
      socket.emit('game:coach', {
        title: 'Too Early to Shout ANO!',
        reason: `You have ${p.hand.length} cards. Shout ANO! when you have 2 cards (right before playing down to 1) or 1 card left.`
      });
    }
  });

  socket.on('game:resolveChallenge', ({ callBluff }) => {
    const room = rooms.get(activeRoomCode);
    if (!room || !room.game || !room.game.pendingChallenge) return;
    const G = room.game;
    const ch = G.pendingChallenge;
    const pIdx = room.players.findIndex(p => p.token === activeToken);
    if (pIdx !== ch.targetIdx) return;

    G.pendingChallenge = null;
    const actor = room.players[ch.actorIdx];
    const target = room.players[ch.targetIdx];

    if (ch.type === 'liar') {
      if (callBluff) {
        if (ch.isBluff) {
          drawForPlayer(room, ch.actorIdx, 2);
          G.log = `🚨 CAUGHT! ${actor.name} was bluffing and draws +2!`;
        } else {
          drawForPlayer(room, ch.targetIdx, 2);
          G.log = `😅 HONEST PLAY! ${actor.name} told the truth — ${target.name} draws +2!`;
        }
      } else {
        G.log = `🤝 ${target.name} trusted ${actor.name}'s Liar's Card.`;
      }
      G.currentPlayer = ch.targetIdx;
    } else if (ch.type === 'wild4') {
      if (callBluff) {
        if (ch.hadMatchBeforeWild4) {
          drawForPlayer(room, ch.actorIdx, 4);
          G.pendingDraw = 0; G.pendingDrawMin = 0;
          G.log = `⚖️ CHALLENGE WON! ${actor.name} held a matching color and draws 4!`;
          G.currentPlayer = ch.targetIdx;
        } else {
          drawForPlayer(room, ch.targetIdx, 6);
          G.pendingDraw = 0; G.pendingDrawMin = 0;
          G.log = `😬 CHALLENGE LOST! ${actor.name} played legally — ${target.name} draws 6!`;
          G.currentPlayer = nextActiveIdx(room, ch.targetIdx, 1);
        }
      } else {
        G.log = `${target.name} accepted the +${G.pendingDraw} threat.`;
      }
    }

    broadcastRoomState(room);
    scheduleBotIfNeeded(room);
  });

  socket.on('game:emote', ({ icon, label }) => {
    const room = rooms.get(activeRoomCode);
    if (!room) return;
    const pIdx = room.players.findIndex(p => p.token === activeToken);
    if (pIdx < 0) return;
    io.to(room.code).emit('game:emote', {
      playerIdx: pIdx,
      name: room.players[pIdx].name,
      icon: String(icon || '😂').slice(0, 4),
      label: cleanName(label, 'Emote')
    });
  });

  socket.on('disconnect', () => {
    if (!activeRoomCode) return;
    const room = rooms.get(activeRoomCode);
    if (!room) return;
    const p = room.players.find(x => x.token === activeToken);
    if (p) p.connected = false;
    broadcastRoomState(room);
  });
});

// Clean up abandoned rooms every 10 minutes
setInterval(() => {
  const cutoff = Date.now() - 45 * 60 * 1000;
  for (const [code, room] of rooms.entries()) {
    const anyOnline = room.players.some(p => !p.isBot && p.connected);
    if (!anyOnline && room.lastActivity < cutoff) {
      clearTimeout(room.botTimer);
      rooms.delete(code);
    }
  }
}, 10 * 60 * 1000);

server.listen(PORT, () => {
  console.log(`ANO multiplayer server listening on port ${PORT}`);
});
