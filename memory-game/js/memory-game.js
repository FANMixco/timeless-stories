import { createStatusView } from "./modules/status.mjs";
import { createSharing } from "./modules/sharing.mjs";
import { createCollectionView } from "./modules/collection.mjs";
import { createImpostorRound } from "./modules/modes/impostor.mjs";
import { initializeAnalytics } from "./modules/analytics.mjs";
import { createGameAudio } from "./modules/audio.mjs";
import { createBackgroundMusic } from "./modules/background-music.mjs";
import { createProgressStore } from "./modules/storage.mjs";
import { createProgressView, optionalAchievementDefinitions, optionalComboAchievementDefinitions } from "./modules/progress.mjs";
import { buildGameModes, createRoundClock, selectActivePairs, getDefeatReason, getModeStatus, normalizeElapsedSeconds, shuffleRemainingCards } from "./modules/rules.mjs";
import { createModalNavigation, createModalLayers } from "./modules/dialogs.mjs";
import { createHomeScreen } from "./modules/home.mjs";
import { createImpostorTrial, impostorTrialStorageKey } from "./modules/impostor-trial.mjs";
import { createPreviewCountdown } from "./modules/preview.mjs";
import { createSpokenCountdown } from "./modules/spoken-countdown.mjs";
import { fitFoldableBoard, fitSplitFoldableBoard, fitStackedFoldableBoard, foldableDialogColumns, watchFoldableViewport } from "./modules/foldable-layout.mjs";

const supportedLanguages = ["en", "es", "fr", "zh"];
const languageStorageKey = "timelessMemoryLanguage";
const themeStorageKey = "timelessMemoryColorMode";
const resetStorageKey = "timelessMemoryResetVersion";
const introStorageKey = "timelessMemoryIntroSeen";
const challengeIntroStorageKeys = {
  timeAttack: "timelessMemoryTimeAttackIntroSeen",
  limitedMoves: "timelessMemoryLimitedMovesIntroSeen"
};
const crazyIntroStorageKey = "timelessMemoryCrazyMirrorsIntroSeen";
const impostorIntroStorageKey = "timelessMemoryImpostorIntroSeen";
const impostorTrial = createImpostorTrial({ getStorage: () => window.localStorage });
let impostorTrialActive = false;
const flashIntroStorageKey = "timelessMemoryFlashIntroSeen";
const flashUnlockStorageKey = "timelessMemoryFlashUnlockNotified";
const modeUnlockNotices = [
  { id: "crazyMirrorsUnlocked", mode: "crazyMirrors", storageKey: "timelessMemoryCrazyMirrorsUnlockNotified", icon: "mirror", isUnlocked: isCrazyMirrorsUnlocked },
  { id: "memoryFlashUnlocked", mode: "memoryFlash", storageKey: flashUnlockStorageKey, icon: "power", isUnlocked: isMemoryFlashUnlocked },
];
let previewPhase = null;
let previewRemaining = null;
let previewFlipTimer = null;
let turnSettleTimer = null;
let mistakes = 0;
let impostorRound = null;
let lastImpostorVariationIndex = null;
let impostorAccusationCard = null;
let impostorNoticeKey = "ready";
const queuedModeUnlocks = new Set();
let shuffleTimer = null;
let impostorArrivalTimer = null;
let impostorArrivalRun = 0;
let shuffleAnimations = [];
const collectionStorageKey = "timelessMemoryCollection";
const soundStorageKey = "timelessMemorySoundEnabled";
const spokenCountdownStorageKey = "timelessMemorySpokenCountdownEnabled";
const musicStorageKey = "timelessMemoryMusicEnabled";
const matchToastsStorageKey = "timelessMemoryMatchToastsEnabled";
const tipsStorageKey = "timelessMemoryTipsEnabled";
const shortNamesStorageKey = "timelessMemoryShortNamesEnabled";
const modeStorageKey = "timelessMemoryMode";
const hardModeStorageKey = "timelessMemoryHardMode";
const challengeStatsStorageKey = "timelessMemoryChallenges:v1";
const recordsStorageKey = "timelessMemoryRecords:v1";
const searchParams = new URLSearchParams(window.location.search);
const flashTestEnabled = searchParams.get("mode") === "ultimate";
const requestedMode = flashTestEnabled ? "memoryFlash" : searchParams.get("mode");
const isEmbedded = searchParams.get("embed") === "1";
const storeVersion = searchParams.get("version");
// URL preferences are launch hints; subsequent game settings remain independent.
for (const [parameter, supported, key] of [
  ["lang", supportedLanguages, languageStorageKey],
  ["theme", ["system", "light", "dark"], themeStorageKey],
]) {
  const value = searchParams.get(parameter);
  if (supported.includes(value)) {
    try { window.localStorage.setItem(key, value); } catch {}
  }
}
const ratingUrl = ["play", "android"].includes(storeVersion)
  ? "https://play.google.com/store/apps/details?id=com.federiconavarrete.tstories.twa"
  : ["microsoft", "windows"].includes(storeVersion)
    ? "https://apps.microsoft.com/detail/9PL6H4P9JHGX"
    : storeVersion === "amazon" ? "https://www.amazon.com/dp/B0HPXLSCPW/" : null;
let hardModeEnabled = readHardModeEnabled();
if (searchParams.get("hard") === "true") hardModeEnabled = true;
let gameModes = buildGameModes(hardModeEnabled);
let progressStore = createProgressStore({ getStorage: () => window.localStorage,
  recordsStorageKey, challengeStatsStorageKey, modeStorageKey, gameModes });
let gameMode = readGameMode();
let pendingHome = false;
// TEMPORARY IMPOSTOR PLAYTEST — remove before book-entitlement release.
// Removal checklist: docs/memory-game-architecture.md#temporary-impostor-playtest-access
let pendingImpostorPlaytest = false;
let aboutBookTapCount = 0;
let aboutBookLastTap = 0;
let gameDefeated = false;
let attemptStarted = false;
let attemptHardMode = false;
let attemptFinished = false;
let mismatchTimer = null;
let matchToastsEnabled = readMatchToastsEnabled();
let tipsEnabled = readTipsEnabled();
let shortNamesEnabled = readShortNamesEnabled();
const soundEffectCreators = ["ALEXIS_GAMING_CAM", "freesound_community", "Yodguard", "Game Studio"];
let soundEnabled = readSoundEnabled();
let spokenCountdownEnabled = readSpokenCountdownEnabled();
let musicEnabled = readMusicEnabled();
const backgroundMusic = createBackgroundMusic({
  createAudio: source => typeof window.Audio === "function" ? new window.Audio(source) : null,
  isEnabled: () => musicEnabled,
  isHidden: () => document.visibilityState === "hidden",
});
const audio = createGameAudio({
  getAudioContext: () => window.AudioContext || window.webkitAudioContext,
  fetch: (...args) => fetch(...args),
  isEnabled: () => soundEnabled,
  isHidden: () => document.visibilityState === "hidden",
});
function prepareGameAudio() { audio.prepare(); }
function playGameSound(name, rate) { return audio.play(name, rate); }
function stopGameSounds() { audio.stopAll(); spokenCountdown.stop(); }
const spokenCountdown = createSpokenCountdown({
  getSynthesis: () => window.speechSynthesis,
  createUtterance: text => typeof window.SpeechSynthesisUtterance === "function" ? new window.SpeechSynthesisUtterance(text) : null,
  isEnabled: () => soundEnabled && spokenCountdownEnabled,
  isHidden: () => document.visibilityState === "hidden" || modalPanels.some(panel => panel?.classList.contains("is-visible")),
  getLanguage: () => currentLanguage,
});
const achievementsStorageKey = "timelessMemoryAchievements";
let completedPerformance = null;
let shareResult = null;
const achievementDefinitions = [
  { id: "legendary", icon: "trophy", color: "#c49118" },
  { id: "victory", icon: "star-full", color: "#a57a10" },
  { id: "lightning", icon: "power", color: "#1484bd" },
  { id: "timeVictor", icon: "clock", color: "#197d77" },
  { id: "moveVictor", icon: "routes", color: "#b16a32" },
  { id: "scenes", icon: "video-camera", color: "#9c64cf" },
  { id: "directorsMaster", icon: "movie-filter", color: "#9c64cf" },
  { id: "golden", icon: "mirror", color: "#c49118" },
  { id: "goldenCollector", icon: "gold", color: "#c49118" },
  { id: "master", icon: "crown", color: "#c45f87" },
  { id: "hardTimeVictor", icon: "clock", color: "#9862bd", secret: true },
  { id: "hardMoveVictor", icon: "routes", color: "#9862bd", secret: true },
];
const supportedThemes = ["system", "light", "dark"];
const previewRewardThresholdSeconds = 30;
const mismatchFlipBackDelayMs = 1200;
const i18nCacheVersion = "__MEMORY_ASSET_VERSION__";
let linkRegistry = null;
let localizedLinks = null;
let selectionRules = null;
const board = document.getElementById("board");
const impostorControlsAboveMedia = window.matchMedia?.("(min-width: 641px) and (min-height: 600px)");
const comboToast = document.createElement("div");
comboToast.id = "comboToast";
comboToast.className = "combo-toast";
comboToast.hidden = true;
comboToast.setAttribute("aria-hidden", "true");
document.querySelector(".board-area").append(comboToast);
let activeCombo = 0;
let bestCombo = 0;
let comboToastTimer = null;
const movesValue = document.getElementById("movesValue");
const matchesValue = document.getElementById("matchesValue");
const timeValue = document.getElementById("timeValue");
const matchInsight = document.getElementById("matchInsight");
const matchInsightTitle = document.getElementById("matchInsightTitle");
const matchInsightText = document.getElementById("matchInsightText");
const selectedStory = document.getElementById("selectedStory");
const selectedStoryTitle = document.getElementById("selectedStoryTitle");
const selectedStoryText = document.getElementById("selectedStoryText");
const legendToast = document.getElementById("legendToast");
const legendToastContainer = legendToast.parentElement;
const foldableMatchSlot = document.getElementById("foldableMatchSlot");
const legendToastContent = document.getElementById("legendToastContent");
const legendToastTitle = document.getElementById("legendToastTitle");
const legendToastText = document.getElementById("legendToastText");
const legendToastClose = document.getElementById("legendToastClose");
const winPanel = document.getElementById("winPanel");
const gameOverPanel = document.getElementById("gameOverPanel");
const winTitle = document.getElementById("winTitle");
const winMessage = document.getElementById("winMessage");
const legendsPanel = document.getElementById("legendsPanel");
const legendsPanelTitle = document.getElementById("legendsPanelTitle");
const legendsList = document.getElementById("legendsList");
const legendsRarityNote = document.getElementById("legendsRarityNote");
const rarityPanel = document.getElementById("rarityPanel");
const rarityPanelTitle = document.getElementById("rarityPanelTitle");
const rarityPreviewList = document.getElementById("rarityPreviewList");
const gameFooter = document.getElementById("gameFooter");
const gameLayout = document.querySelector(".game-layout");
const gameShell = document.querySelector(".game-shell");
const gameHome = document.getElementById("gameHome");
const homeModes = document.querySelector(".home-modes");
const gameHeader = document.querySelector(".game-top");
const gameSidebar = document.querySelector(".game-sidebar");
let foldablePane = null;
let foldableSplit = null;
let foldableStack = null;
const aboutPanel = document.getElementById("aboutPanel");
const closeAboutButton = document.getElementById("closeAboutButton");
const restartPanel = document.getElementById("restartPanel");
const cancelRestartButton = document.getElementById("cancelRestartButton");
let aboutReturnFocus = null;
const newGameButton = document.getElementById("newGameButton");
const languageControl = document.getElementById("languageControl");
const languageButton = document.getElementById("languageButton");
const languageMenu = document.getElementById("languageMenu");
const settingsButton = document.getElementById("settingsButton");
const settingsPanel = document.getElementById("settingsPanel");
const closeSettingsButton = document.getElementById("closeSettingsButton");
const soundToggle = document.getElementById("soundToggle");
const spokenCountdownToggle = document.getElementById("spokenCountdownToggle");
const musicToggle = document.getElementById("musicToggle");
const matchToastsToggle = document.getElementById("matchToastsToggle");
const tipsToggle = document.getElementById("tipsToggle");
const shortNamesToggle = document.getElementById("shortNamesToggle");
const hardModeToggle = document.getElementById("hardModeToggle");
const shareButton = document.getElementById("shareButton");
const hintButton = document.getElementById("hintButton");
const topViewLegendsButton = document.getElementById("topViewLegendsButton");
const collectionButton = document.getElementById("collectionButton");
const contributionPanel = document.getElementById("contributionPanel");
const contributionFrame = document.getElementById("contributionFrame");
const closeContributionButton = document.getElementById("closeContributionButton");
const collectionPanel = document.getElementById("collectionPanel");
const closeCollectionButton = document.getElementById("closeCollectionButton");
const achievementsButton = document.getElementById("achievementsButton");
const achievementsPanel = document.getElementById("achievementsPanel");
const achievementPanel = document.getElementById("achievementPanel");
const closeAchievementsButton = document.getElementById("closeAchievementsButton");
const closeAchievementButton = document.getElementById("closeAchievementButton");
let achievements = readAchievements();
let achievementQueue = [];
let currentAchievement = null;
let achievementReturnFocus = null;
let discoveries = readDiscoveries();
let collectionDetailTrigger = null;
let collectionRarityTrigger = null;
const playAgainButton = document.getElementById("playAgainButton");
const winRecordsButton = document.getElementById("winRecordsButton");
const viewLegendsButton = document.getElementById("viewLegendsButton");
const winShareButton = document.getElementById("winShareButton");
const closeWinButton = document.getElementById("closeWinButton");
const closeLegendsButton = document.getElementById("closeLegendsButton");
const closeRarityButton = document.getElementById("closeRarityButton");
const previewRewardButton = document.getElementById("previewRewardButton");
const getCopyButton = document.getElementById("getCopyButton");
const legendsGetCopyButton = document.getElementById("legendsGetCopyButton");
if (isEmbedded) gameMode = "classic";
if (searchParams.get("hard") === "true") hardModeEnabled = true;
let memoryGame = { pairs: [] };

let firstCard = null;
let secondCard = null;
let lockBoard = false;
let moves = 0;
let matches = 0;
let elapsedSeconds = 0;
let toastTimer = null;
let iosInstallSuggested = false;
let gameCompleted = false;
let introRunning = false;
let hintPressCount = 0;
let tutorialRunId = 0;
let translations = null;
let deck = [];
let activePairs = [];
let hardModeUnlockedShown = false;
let currentLanguage = "en";
let pendingLanguage = null;
let pendingDataReset = false;
let confirmedLanguageReload = false;
let modalDetailPair = null;
let modalRarity = null;
const impostorRulesPanel = document.getElementById("impostorRulesPanel");
const modeDetailsPanel = document.getElementById("modeDetailsPanel");
let modeDetailsMode = null;
const modalPanels = [modeDetailsPanel, impostorRulesPanel, contributionPanel, winPanel, gameOverPanel, collectionPanel, legendsPanel, rarityPanel, aboutPanel, restartPanel, achievementsPanel, achievementPanel, settingsPanel];
const openScrollPanels = new Set();
const modalLayers = createModalLayers([
  { panel: modeDetailsPanel, close: closeModeDetails, focus: () => document.getElementById("closeModeDetailsButton").focus() },
  { panel: impostorRulesPanel, close: closeImpostorRules, focus: () => document.getElementById("closeImpostorRulesButton").focus() },
  { panel: achievementPanel, close: closeAchievement, focus: () => closeAchievementButton.focus() },
  { panel: contributionPanel, close: closeContribution, focus: () => closeContributionButton.focus() },
  { panel: restartPanel, close: closeRestartPanel, focus: () => cancelRestartButton.focus() },
  { panel: settingsPanel, close: closeSettings, focus: () => closeSettingsButton.focus() },
  { panel: achievementsPanel, close: closeAchievements, focus: () => closeAchievementsButton.focus() },
  { panel: aboutPanel, close: closeAboutPanel, focus: () => closeAboutButton.focus() },
  { panel: rarityPanel, close: closeRarityPanel, focus: () => closeRarityButton.focus({ preventScroll: true }) },
  { panel: legendsPanel, close: closeLegendsPanel, focus: () => closeLegendsButton.focus() },
  { panel: collectionPanel, close: closeCollection, focus: () => closeCollectionButton.focus({ preventScroll: true }) },
  { panel: gameOverPanel, close: closeGameOver, focus: () => document.getElementById("tryAgainButton").focus() },
  { panel: winPanel, close: closeWinPanel, focus: () => closeWinButton.focus() }
]);


// Move focus during screen navigation only after keyboard interaction. Dialogs
// retain their own focus management regardless of the input method.
let keyboardNavigation = false;
function focusNavigationControl(element) {
  if (keyboardNavigation) element.focus({ preventScroll: true });
  else if (document.activeElement === element) element.blur();
}

const homeScreen = createHomeScreen({ document, modes: gameModes, getModes: () => gameModes,
  focusNavigationControl,
  reduceMotion: () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches),
  onChoose: applyGameMode,
  onImpostorTrial: startImpostorTrial,
  onLocked: openModeDetails,
  onSettings: openSettings, onRecords: openAchievements, onCollection: openCollection, onReturn: requestHome
});
homeScreen.bind();

function renderModeDetails() {
  if (!modeDetailsMode) return;
  const book = modeDetailsMode === "impostor";
  const copyText = (target, source) => { document.getElementById(target).textContent = document.getElementById(source).textContent; };
  copyText("modeDetailsTitle", `home-${modeDetailsMode}-name`);
  copyText("modeDetailsDescription", `home-${modeDetailsMode}-description`);
  copyText("modeDetailsRequirement", book ? "homeSixthMirrorSubtitle" : `home-${modeDetailsMode}-requirement`);
  document.getElementById("modeDetailsStatus").hidden = !book;
  document.getElementById("impostorTrialControls").hidden = !book || hasBookEntitlement();
  if (book) copyText("modeDetailsStatus", "homeSixthMirrorStatus");
  document.getElementById("modeDetailsProgress").hidden = book;
  document.getElementById("modeDetailsAwards").hidden = book;
  document.getElementById("homeSixthMirrorBook").hidden = !book || !getDigitalBookUrl();
  if (!book) {
    copyText("modeDetailsProgressLabel", `home-${modeDetailsMode}-progress`);
    const source = document.getElementById(`home-${modeDetailsMode}-meter`);
    const meter = document.getElementById("modeDetailsMeter");
    meter.max = source.max;
    meter.value = source.value;
    meter.setAttribute("aria-label", document.getElementById("modeDetailsProgressLabel").textContent);
  }
}

function openModeDetails(mode) {
  modeDetailsMode = mode;
  renderModeDetails();
  modeDetailsPanel.classList.add("is-visible");
  syncModalScrollLock();
}

function closeModeDetails() {
  modeDetailsPanel.classList.remove("is-visible");
  syncModalScrollLock();
  document.getElementById(modeDetailsMode === "impostor" ? "impostorBookGate" : `home-${modeDetailsMode}`).focus({ preventScroll: true });
}

document.getElementById("closeModeDetailsButton").addEventListener("click", closeModeDetails);
modeDetailsPanel.addEventListener("click", event => { if (event.target === modeDetailsPanel) closeModeDetails(); });
document.getElementById("modeDetailsAwards").addEventListener("click", () => {
  openAchievements();
  selectProgressTab("achievements");
  closeModeDetails();
  modalLayers.focusActive();
});

function showHome() {
  impostorTrialActive = false;
  pendingHome = false;
  // A testing round never becomes the saved/default mode or a home unlock.
  if (!isModeUnlocked(gameMode)) {
    const savedMode = readGameMode();
    gameMode = isModeUnlocked(savedMode) ? savedMode : "classic";
    renderGameModes();
  }
  newGame({ startPreview: false });
  renderHomeScreen();
  homeScreen.show(gameMode);
  syncModalHistory();
  window.scrollTo({ top: 0, left: 0, behavior: "auto" });
}

function requestHome() {
  if (isEmbedded) return;
  if (!hasGameInProgress()) { showHome(); return; }
  pendingLanguage = null;
  pendingDataReset = false;
  pendingHome = true;
  renderRestartConfirmation();
  restartPanel.classList.add("is-visible");
  cancelRestartButton.focus({ preventScroll: true });
  syncModalScrollLock();
}

const progressView = createProgressView({ document,
  getState: () => ({ memoryGame, achievements, completedPerformance, currentLanguage }),
  readPersonalRecords, readChallengeStats, getPairCount, getRecordConfiguration, formatTime,
  setElementText, setElementHidden, achievementDefinitions, onTabChange: syncModalHistory, gameModes,
  isModeUnlocked });
const collectionView = createCollectionView({ document,
  getState: () => ({ memoryGame, discoveries, currentLanguage, linkRegistry }),
  getMirrorCatalogue, getMirrorId, getPairComparison, getPairIcon, getOriginFlag,
  setElementText, setElementHidden, openRarityPanel,
  onOpenPair(pair, card) {
    collectionDetailTrigger = card;
    modalDetailPair = pair;
    renderLegendsList([pair], pair);
    legendsPanel.classList.add("is-visible", "is-collection-detail");
    collectionPanel.inert = true;
    collectionPanel.setAttribute("aria-modal", "false");
    closeLegendsButton.focus();
    syncModalScrollLock();
  },
});
const sharing = createSharing({ window, document, getNavigator: () => navigator,
  getState: () => ({ memoryGame, shareResult, currentLanguage, ratingUrl }),
  shareButton, formatTime, getShareUrl, setActionButtonContent, getShareIconClass });
const statusView = createStatusView({ document, formatTime });
const roundClock = createRoundClock({ now: () => Date.now(),
  schedule: (callback, delay) => window.setInterval(callback, delay),
  cancel: id => window.clearInterval(id),
  onTick(seconds) {
    const nextSeconds = normalizeElapsedSeconds(gameModes, gameMode, seconds);
    if (nextSeconds !== elapsedSeconds || (impostorRound?.remainingSeconds != null && formatTime(impostorRound.remainingSeconds) !== timeValue.textContent)) {
      elapsedSeconds = nextSeconds;
      updateStatus();
    }
    endChallengeIfNeeded(false);
    updateSpokenCountdown();
  },
});
const previewCountdown = createPreviewCountdown({ now: () => Date.now(),
  schedule: (callback, delay) => window.setInterval(callback, delay),
  cancel: id => window.clearInterval(id),
  onTick(remaining) { previewRemaining = remaining; updateStatus(); updateSpokenCountdown(); },
  onComplete: finishMemoryPreview,
});
const modalNavigation = createModalNavigation({ history: !isEmbedded ? window.history : null,
  getSnapshot: getModalSnapshot, restoreSnapshot: restoreModalSnapshot,
  onBackToHome: requestHome,
});

function getModalSnapshot() {
  return {
    screen: homeScreen.visible ? "home" : "game",
    panels: modalPanels.filter(panel => panel?.classList.contains("is-visible")).map(panel => panel.id),
    detail: modalDetailPair,
    rarity: modalRarity,
    achievement: currentAchievement,
    language: pendingLanguage,
    reset: pendingDataReset,
    home: pendingHome,
    impostorPlaytest: pendingImpostorPlaytest,
    progressTab: progressView.tab,
    modeDetails: modeDetailsMode
  };
}


function syncModalHistory() { modalNavigation.sync(); }
function restoreModalSnapshot(snapshot) {
  if (snapshot.screen === "home" && !homeScreen.visible) showHome();
  else if (snapshot.screen === "game" && homeScreen.visible) homeScreen.hide();
  const visible = new Set(snapshot.panels.filter(id => {
    // Forward must not resurrect a previous round's completion dialogs.
    if (id === "winPanel" || (id === "legendsPanel" && !snapshot.detail)) return gameCompleted;
    if (id === "gameOverPanel") return gameDefeated;
    if (id === "restartPanel") return snapshot.reset === true || hasGameInProgress();
    if (id === "achievementPanel") return Boolean(currentAchievement && snapshot.achievement === currentAchievement);
    return true;
  }));
  const rarityReturnFocus = visible.has("rarityPanel") ? null : collectionRarityTrigger;
  if (!visible.has("modeDetailsPanel") && modeDetailsPanel.classList.contains("is-visible")) closeModeDetails();
  if (visible.has("modeDetailsPanel")) {
    modeDetailsMode = snapshot.modeDetails;
    renderModeDetails();
  }
  if (!visible.has("impostorRulesPanel") && impostorRulesPanel.classList.contains("is-visible")) closeImpostorRules();
  if (!visible.has("rarityPanel")) closeRarityPanel();
  if (!visible.has("legendsPanel")) closeLegendsPanel();
  if (!visible.has("contributionPanel") && contributionPanel.classList.contains("is-visible")) closeContribution();
  if (!visible.has("collectionPanel") && collectionPanel.classList.contains("is-visible")) closeCollection();
  if (!visible.has("aboutPanel") && aboutPanel.classList.contains("is-visible")) closeAboutPanel();
  if (!visible.has("restartPanel") && restartPanel.classList.contains("is-visible")) closeRestartPanel();
  if (!visible.has("achievementsPanel") && achievementsPanel.classList.contains("is-visible")) closeAchievements();
  if (!visible.has("settingsPanel") && settingsPanel.classList.contains("is-visible")) closeSettings();
  modalPanels.forEach(panel => panel?.classList.toggle("is-visible", visible.has(panel.id)));
  pendingLanguage = visible.has("restartPanel") && supportedLanguages.includes(snapshot.language) ? snapshot.language : null;
  pendingDataReset = visible.has("restartPanel") && snapshot.reset === true;
  pendingHome = visible.has("restartPanel") && snapshot.home === true;
  pendingImpostorPlaytest = visible.has("restartPanel") && snapshot.impostorPlaytest === true;
  renderRestartConfirmation();
  if (currentAchievement && !visible.has("achievementPanel")) {
    currentAchievement = null;
    showNextAchievement();
  }
  if (visible.has("achievementsPanel")) {
    renderAchievements();
    selectProgressTab(snapshot.progressTab);
  }
  modalDetailPair = snapshot.detail;
  modalRarity = snapshot.rarity;
  if (visible.has("legendsPanel")) {
    renderLegendsList(snapshot.detail ? [snapshot.detail] : undefined, snapshot.detail);
    legendsPanel.classList.toggle("is-collection-detail", Boolean(snapshot.detail));
    if (snapshot.detail && !collectionDetailTrigger) collectionDetailTrigger = collectionButton;
  }
  if (visible.has("rarityPanel")) {
    renderRarityPreviewList(snapshot.rarity);
    if (visible.has("collectionPanel") && !collectionRarityTrigger) {
      const group = [...document.getElementById("collectionGroups").children]
        .find(item => item.dataset.rarity === snapshot.rarity);
      collectionRarityTrigger = group?.querySelector(".collection-info") ?? closeCollectionButton;
    }
  }
  if (visible.has("contributionPanel")) loadContributionForm();
  const coveredCollection = visible.has("collectionPanel") && (visible.has("contributionPanel") || visible.has("rarityPanel") || Boolean(snapshot.detail));
  collectionPanel.inert = coveredCollection;
  collectionPanel.setAttribute("aria-modal", String(!coveredCollection));
  // Move focus into the newly active layer (including after Forward).
  modalLayers.focusActive();
  syncModalScrollLock();
  // Back can advance the notification queue; record the newly active award.
  syncModalScrollLock();
  restoreCollectionRarityFocus(rarityReturnFocus);
  if (!currentAchievement && achievementReturnFocus) {
    if (!modalPanels.some(panel => panel.classList.contains("is-visible"))) achievementReturnFocus.focus?.({ preventScroll: true });
    achievementReturnFocus = null;
  }
}

window.addEventListener("popstate", event => modalNavigation.handlePopState(event));

const languageLabels = {
  en: "English",
  es: "Español",
  fr: "Français",
  zh: "中文",
};

function getStoredTheme() {
  const requestedTheme = searchParams.get("theme");
  if (supportedThemes.includes(requestedTheme)) return requestedTheme;
  try {
    const storedTheme = window.localStorage.getItem(themeStorageKey);
    return supportedThemes.includes(storedTheme) ? storedTheme : "system";
  } catch (error) {
    return "system";
  }
}

function readDiscoveries() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(collectionStorageKey));
    return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : []);
  } catch (error) {
    return new Set();
  }
}

function getMirrorId(pair) {
  return `${pair.source}|${pair.mirror}`;
}

function readAchievements() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(achievementsStorageKey));
    return Object.fromEntries([...achievementDefinitions, ...optionalComboAchievementDefinitions]
      .filter(({ id }) => typeof saved?.[id] === "string" && Number.isFinite(Date.parse(saved[id])))
      .map(({ id }) => [id, saved[id]]));
  } catch { return {}; }
}

function evaluateAchievements(completed = false) {
  achievements = { ...readAchievements(), ...achievements };
  const catalogue = getMirrorCatalogue();
  const found = catalogue.filter(pair => discoveries.has(getMirrorId(pair)));
  const regularLegends = catalogue.filter(pair => !pair.rarity);
  const directorsCut = catalogue.filter(pair => pair.rarity === "rare");
  const goldenMirrors = catalogue.filter(pair => pair.rarity === "ultra-rare");
  const challengeStats = readChallengeStats();
  const conditions = {
    legendary: regularLegends.length > 0 && regularLegends.every(pair => discoveries.has(getMirrorId(pair))),
    victory: completed || found.length > 0,
    lightning: completed && gameModes[gameMode].tracksTime !== false && elapsedSeconds < 30,
    timeVictor: challengeStats.timeAttack.victories > 0,
    moveVictor: challengeStats.limitedMoves.victories > 0,
    hardTimeVictor: (challengeStats.timeAttack.hardVictories || 0) > 0,
    hardMoveVictor: (challengeStats.limitedMoves.hardVictories || 0) > 0,
    golden: found.some(pair => pair.rarity === "ultra-rare"),
    scenes: found.some(pair => pair.rarity === "rare"),
    directorsMaster: directorsCut.length > 0 && directorsCut.every(pair => discoveries.has(getMirrorId(pair))),
    goldenCollector: goldenMirrors.length > 0 && goldenMirrors.every(pair => discoveries.has(getMirrorId(pair))),
    master: catalogue.length > 0 && found.length === catalogue.length,
  };
  for (const { id } of achievementDefinitions) {
    if (!conditions[id] || achievements[id]) continue;
    achievements[id] = new Date().toISOString();
    achievementQueue.push(id);
  }
  try { window.localStorage.setItem(achievementsStorageKey, JSON.stringify(achievements)); } catch {}
  updateAchievementsVisibility();
  queueModeUnlocks();
  renderHomeScreen();
}

// Records are independent of achievements and discoveries. Only completed boards
// enter this store; previous results and all-time bests serve different comparisons.


function readPersonalRecords(mode = "classic") { return progressStore.readPersonalRecords(mode); }
function getRecordConfiguration(pairCount = getPairCount()) {
  // This legacy store remains exclusively Classic; challenges have their own store.
  return `standard:${pairCount}`;
}

function readGameMode() { return progressStore.readGameMode(); }
function readHardModeEnabled() {
  try { return window.localStorage.getItem(hardModeStorageKey) === "true"; }
  catch { return false; }
}
function readAchievement(id) {
  try { return typeof readAchievements()[id] === "string"; }
  catch { return false; }
}
function setHardModeEnabled(enabled) {
  if (enabled && !readAchievement("master") && searchParams.get("hard") !== "true") return;
  hardModeEnabled = enabled;
  if (!enabled) attemptHardMode = false;
  try { window.localStorage.setItem(hardModeStorageKey, String(enabled)); } catch {}
  gameModes = buildGameModes(enabled);
  progressStore = createProgressStore({ getStorage: () => window.localStorage,
    recordsStorageKey, challengeStatsStorageKey, modeStorageKey, gameModes });
  renderGameModes();
  applyUiCopy();
  if (settingsPanel.classList.contains("is-visible")) {
    document.getElementById("hardModeToggle").disabled = !readAchievement("master");
  }
}
function readChallengeStats() { return progressStore.readChallengeStats(); }

function beginAttempt() {
  if (attemptStarted) return;
  attemptStarted = true;
  attemptHardMode = hardModeEnabled;
  if (!gameModes[gameMode].record) return;
  progressStore.beginChallenge(gameMode);
  updateAchievementsVisibility();
}
function finishChallenge(won) {
  if (!gameModes[gameMode].record || !attemptStarted || attemptFinished) return;
  attemptFinished = true;
  completedPerformance = progressStore.completeChallenge(gameMode, won, { time: elapsedSeconds, moves, hardMode: attemptHardMode });
  if (completedPerformance) completedPerformance.hideTime = gameModes[gameMode].tracksTime === false;
}
function updateAchievementsVisibility() {
  const stats = readChallengeStats();
  const hasProgress = achievementDefinitions.some(({ id }) => achievements[id]) ||
    Object.keys(gameModes).some(mode => gameModes[mode].record && stats[mode].attempts > 0);
  setElementHidden(achievementsButton, !hasProgress);
}


function renderChallengeStats() { progressView.renderChallenges(); }
function renderGameModes() {
  const modeConfig = gameModes[gameMode];
  const modeName = (memoryGame.modes[gameMode].nameTemplate || memoryGame.modes[gameMode].name)
    .replaceAll("{moves}", modeConfig.moves);
  setElementText(document.getElementById("activeGameMode"), modeName);
  setElementHidden(document.getElementById("activeGameMode"), true);
  document.getElementById("gameTitle").textContent = modeName;
  const subtitle = document.querySelector(".game-subtitle");
  if (hardModeEnabled && !isEmbedded) {
    subtitle.textContent = memoryGame.settings.hardMode || "Hard mode";
    setElementHidden(subtitle, false);
  } else {
    setElementHidden(subtitle, true);
  }
}

function isCrazyMirrorsUnlocked() {
  const earned = { ...achievements, ...readAchievements() };
  const eligibleAwards = achievementDefinitions.filter(({ secret }) => !secret);
  return eligibleAwards.length > 0 && eligibleAwards.filter(({ id }) => earned[id]).length / eligibleAwards.length >= 0.75;
}

function isMemoryFlashUnlocked() {
  const earned = { ...achievements, ...readAchievements() };
  return achievementDefinitions.every(({ id }) => earned[id]);
}

// The future book provider establishes this host entitlement before loading.
// Deliberately no URL, achievement or local-storage bypass.
function hasBookEntitlement() { return window.timelessMemoryEntitlements?.book === true; }

function isModeUnlocked(mode) {
  if (mode === "impostor") return hasBookEntitlement();
  if (mode === "crazyMirrors") return isCrazyMirrorsUnlocked();
  if (mode === "memoryFlash") return flashTestEnabled || isMemoryFlashUnlocked();
  return true;
}

function queueModeUnlocks() {
  for (const notice of modeUnlockNotices) {
    if (!notice.isUnlocked() || queuedModeUnlocks.has(notice.id)) continue;
    try { if (window.localStorage.getItem(notice.storageKey)) continue; } catch {}
    queuedModeUnlocks.add(notice.id);
    achievementQueue.push(notice.id);
  }
}

function isIos() {
  return /iPad|iPhone|iPod/i.test(navigator.userAgent || "") ||
    (/Macintosh|MacIntel/i.test(`${navigator.userAgent || ""} ${navigator.platform || ""}`) && navigator.maxTouchPoints > 1);
}

function getBookstore() {
  if (["play", "android"].includes(storeVersion)) return "googlePlay";
  // An explicit distribution (including Amazon and Microsoft) overrides the OS.
  if (storeVersion) return "amazon";
  // Best effort: Silk and known Fire tablet identifiers, not Android alone.
  if (/\bSilk\/|\bKindle Fire\b|\bKF[A-Z0-9]+\b/i.test(navigator.userAgent || "")) return "amazon";
  if (isIos()) return "appleBooks";
  return /Android/i.test(navigator.userAgent || "") ? "googlePlay" : "amazon";
}

function getDigitalBookUrl() {
  const store = getBookstore();
  return resolveGameHref(store === "amazon" ? memoryGame.getCopyHref : `digitalBooks.${store}`);
}

function renderHomeScreen() {
  const earned = { ...achievements, ...readAchievements() };
  const eligible = achievementDefinitions.filter(({ secret }) => !secret);
  homeScreen.render(memoryGame, { hardMode: hardModeEnabled, ratingUrl,
    digitalBookUrl: getDigitalBookUrl(), impostorUnlocked: isModeUnlocked("impostor"),
    impostorTrialsRemaining: impostorTrial.remaining(),
    unlockProgress: {
      crazyMirrors: { earned: eligible.filter(({ id }) => earned[id]).length, required: Math.ceil(eligible.length * 0.75) },
      memoryFlash: { earned: achievementDefinitions.filter(({ id }) => earned[id]).length, required: achievementDefinitions.length },
    },
    crazyMirrorsUnlocked: isCrazyMirrorsUnlocked(), memoryFlashUnlocked: isModeUnlocked("memoryFlash") });
  renderModeDetails();
}

function applyGameMode(mode) {
  if (!Object.hasOwn(gameModes, mode) || !isModeUnlocked(mode)) return;
  impostorTrialActive = false;
  gameMode = mode;
  try { window.localStorage.setItem(modeStorageKey, mode); } catch {}
  homeScreen.hide();
  renderGameModes();
  startGame();
  focusNavigationControl(newGameButton);
}

function endChallengeIfNeeded(attemptResolved) {
  if (gameCompleted || gameDefeated) return;
  if (impostorRound?.expired) {
    endGame("timeExpired");
    updateImpostorPanel("defeat");
    return;
  }
  const reason = getDefeatReason(gameModes, { mode: gameMode, seconds: elapsedSeconds, moves, matches, mistakes,
    pairCount: getPairCount(), attemptResolved });
  if (reason) endGame(reason);
}

function endGame(reason) {
  if (gameCompleted || gameDefeated || introRunning) return;
  gameDefeated = true;
  if (impostorRound) matchInsight.classList.remove("is-visible");
  resetCombo();
  lockBoard = true;
  stopTimer();
  window.clearTimeout(mismatchTimer);
  mismatchTimer = null;
  finishChallenge(false);
  stopGameSounds();
  playGameSound("gameover");
  hideLegendToast();
  setElementHidden(hintButton, true);
  const copy = memoryGame.modes;
  setElementText(document.getElementById("gameOverTitle"), copy.gameOver);
  setElementText(document.getElementById("gameOverReason"), copy[reason]);
  captureShareResult("loss", reason);
  setElementText(document.getElementById("gameOverSummary"), copy.summary
    .replace("{matches}", matches).replace("{pairs}", getPairCount()).replace("{moves}", moves));
  gameOverPanel.classList.add("is-visible");
  syncModalScrollLock();
  if (!gameOverPanel.inert) document.getElementById("tryAgainButton").focus({ preventScroll: true });
  if (achievementsPanel.classList.contains("is-visible")) renderChallengeStats();
}

function saveCompletedPerformance() {
  if (gameModes[gameMode].record) return completedPerformance;
  if (completedPerformance || !gameCompleted || matches !== getPairCount()) return completedPerformance;
  completedPerformance = progressStore.completePersonalRecords({ mode: gameMode, pairCount: getPairCount(), time: elapsedSeconds, moves });
  return completedPerformance;
}
function renderPersonalRecords() { progressView.renderRecords(); }

function renderCompletedPerformance() { progressView.renderCompleted(); }
function renderAchievements() { progressView.render(); }
function selectProgressTab(tab, focus) { progressView.selectTab(tab, focus); }
function openAchievements() {
  renderAchievements();
  selectProgressTab("records");
  achievementsPanel.classList.add("is-visible");

  closeAchievementsButton.focus();
  syncModalScrollLock();
}

function closeAchievements() {
  achievementsPanel.classList.remove("is-visible");
  syncModalScrollLock();
  (gameOverPanel.classList.contains("is-visible") ? document.getElementById("gameOverRecordsButton")
    : winPanel.classList.contains("is-visible") ? winRecordsButton : homeScreen.visible ? document.getElementById("homeRecords") : achievementsButton).focus({ preventScroll: true });
}

function queueOptionalAchievements(previousStats) {
  const currentStats = readChallengeStats().matchStats;
  for (const [category, definition] of optionalAchievementDefinitions.entries()) {
    definition.thresholds.forEach((target, level) => {
      if (previousStats[definition.field] < target && currentStats[definition.field] >= target) {
        achievementQueue.push(`optional:${category}:${level}`);
      }
    });
  }
}

function saveComboAchievements() {
  if (!gameCompleted || gameDefeated) return;
  achievements = { ...readAchievements(), ...achievements };
  for (const { id, target } of optionalComboAchievementDefinitions) {
    if (bestCombo < target || achievements[id]) continue;
    achievements[id] = new Date().toISOString();
    achievementQueue.push(id);
  }
  try { window.localStorage.setItem(achievementsStorageKey, JSON.stringify(achievements)); } catch {}
}

function showNextAchievement() {
  if (currentAchievement || !achievementQueue.length || introRunning || previewPhase) return;
  if (!achievementReturnFocus) achievementReturnFocus = document.activeElement;
  currentAchievement = achievementQueue.shift();
  const unlockNotice = modeUnlockNotices.find(notice => notice.id === currentAchievement);
  const [noticeKind, category, level] = currentAchievement.split(":");
  const optionalDefinition = noticeKind === "optional" ? optionalAchievementDefinitions[Number(category)] : null;
  const comboDefinition = optionalComboAchievementDefinitions.find(item => item.id === currentAchievement);
  const definition = optionalDefinition || comboDefinition || (unlockNotice ? { icon: unlockNotice.icon, color: "#1484bd" } : achievementDefinitions.find(item => item.id === currentAchievement));
  const copy = memoryGame.achievements;
  const rewardCopy = optionalDefinition ? {
    name: memoryGame.optionalAchievements.names[Number(category)],
    description: memoryGame.optionalAchievements.earned.replace("{level}", ["I", "II", "III", "IV"][Number(level)]),
  } : comboDefinition ? memoryGame.optionalAchievements.comboItems[currentAchievement]
    : unlockNotice ? { name: memoryGame.modes[unlockNotice.mode].name, description: memoryGame.modes[unlockNotice.mode].unlocked } : copy.items[currentAchievement];
  if (unlockNotice) { try { window.localStorage.setItem(unlockNotice.storageKey, "true"); } catch {} }
  const legendary = currentAchievement === "legendary";
  achievementPanel.style.setProperty("--achievement-color", definition.color);
  achievementPanel.classList.toggle("is-legendary", legendary);
  document.getElementById("achievementIcon").className = `icon achievement-icon icon-${definition.icon}`;
  setElementText(document.getElementById("achievementTitle"), legendary ? copy.legendaryTitle : copy.notification);
  setElementText(document.getElementById("achievementName"), rewardCopy.name);
  setElementHidden(document.getElementById("achievementName"), legendary);
  setElementText(document.getElementById("achievementDescription"), legendary ? copy.legendaryDescription : rewardCopy.description);
  setElementText(document.getElementById("achievementCelebration"), legendary ? copy.celebration : rewardCopy.bonus || "");
  setElementText(document.getElementById("achievementCompletion"), legendary ? copy.completion : "");
  setElementText(document.getElementById("achievementMotto"), legendary ? copy.motto : "");
  const explore = document.getElementById("achievementExplore");
  explore.textContent = copy.explore;
  setElementHidden(explore, !legendary);
  achievementPanel.classList.add("is-visible");
  playGameSound("achievement");
  const descriptionElement = document.getElementById("achievementDescription");
  if (currentAchievement === "master") {
    hardModeUnlockedShown = true;
    if (descriptionElement) {
      const unlocked = memoryGame.settings.hardModeUnlocked || "Hard Mode has been unlocked! Enjoy a new experience.";
      if (unlocked) {
        descriptionElement.textContent = (descriptionElement.textContent || "") + " " + unlocked;
      }
    }
  }
  // Restart the brief celebration for each queued achievement.
  const card = achievementPanel.querySelector?.(".achievement-card");
  card?.getAnimations?.().forEach(animation => { animation.cancel(); animation.play(); });
  closeAchievementButton.focus();
  syncModalScrollLock();
}

function closeAchievement() {
  achievementPanel.classList.remove("is-visible");
  currentAchievement = null;
  if (achievementQueue.length) showNextAchievement();
  else {
    syncModalScrollLock();
    if (winPanel.classList.contains("is-visible")) closeWinButton.focus();
    else achievementReturnFocus?.focus({ preventScroll: true });
    achievementReturnFocus = null;
  }
}

function getMirrorCatalogue() {
  const pairs = [...(memoryGame.pairs || []), ...(memoryGame.rarePairs || []).map((item) => item.pair)];
  return [...new Map(pairs.filter(Boolean).map((pair) => [getMirrorId(pair), pair])).values()];
}

function getPairComparison(pair) {
  return memoryGame.comparisons?.[pair.comparison] || {};
}

function saveCompletedDiscoveries() {
  // Merge other tabs' progress; only the completed game's results grant discoveries.
  discoveries = new Set([...readDiscoveries(), ...discoveries, ...activePairs.map(getMirrorId)]);
  try {
    window.localStorage.setItem(collectionStorageKey, JSON.stringify([...discoveries]));
  } catch (error) {}
  setElementHidden(collectionButton, discoveries.size === 0);
}

function renderCollection() { collectionView.render(); }

function loadContributionForm() {
  const url = document.getElementById("collectionSubmit").getAttribute("href");
  if (!url) return false;
  // Load on demand and keep any typed form values when closing and reopening.
  if (contributionFrame.getAttribute("src") !== url) contributionFrame.setAttribute("src", url);
  return true;
}

function openContribution(event) {
  event.preventDefault();
  if (!loadContributionForm()) return;
  contributionPanel.classList.add("is-visible");
  closeContributionButton.focus();
  syncModalScrollLock();
}

function closeContribution() {
  contributionPanel.classList.remove("is-visible");
  syncModalScrollLock();
  document.getElementById("collectionSubmit").focus({ preventScroll: true });
}

function openCollection() {
  renderCollection();
  collectionPanel.classList.add("is-visible");

  closeCollectionButton.focus();
  syncModalScrollLock();
}

function closeCollection() {
  contributionPanel.classList.remove("is-visible");
  collectionPanel.classList.remove("is-visible");
  (homeScreen.visible ? document.getElementById("homeCollection") : collectionButton).focus({ preventScroll: true });
  syncModalScrollLock();
}

function closeLegendsPanel() {
  modalDetailPair = null;
  legendsPanel.classList.remove("is-visible", "is-collection-detail");
  if (collectionDetailTrigger) {
    collectionPanel.inert = false;
    collectionPanel.setAttribute("aria-modal", "true");
    collectionDetailTrigger.focus({ preventScroll: true });
    collectionDetailTrigger = null;
    renderLegendsList();
  }
  syncModalScrollLock();
}

function resolveTheme(theme) {
  return supportedThemes.includes(theme) ? theme : "system";
}

function applyTheme(theme = getStoredTheme()) {
  const selectedTheme = resolveTheme(theme);
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches;
  const resolvedTheme =
    selectedTheme === "dark" || (selectedTheme === "system" && prefersDark) ? "dark" : "light";
  document.documentElement.dataset.theme = resolvedTheme;
  document.querySelector("meta[name='theme-color']").content =
    resolvedTheme === "dark" ? "#111820" : "#fffaf0";
  for (const mode of supportedThemes) document.getElementById(`theme-${mode}`).checked = mode === selectedTheme;
}

function setTheme(theme) {
  const nextTheme = resolveTheme(theme);
  try {
    window.localStorage.setItem(themeStorageKey, nextTheme);
  } catch (error) {}

  searchParams.set("theme", nextTheme);
  updatePreferenceUrl("theme", nextTheme);
  applyTheme(nextTheme);
}

function updatePreferenceUrl(parameter, value) {
  const url = new URL(window.location.href);
  url.searchParams.set(parameter, value);
  window.history.replaceState(window.history.state, "", url.href);
}

function getShareUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete("embed");
  return url.href;
}

function getStoredLanguage() {
  try {
    return window.localStorage.getItem(languageStorageKey);
  } catch (error) {
    return null;
  }
}

function hasSeenIntro() {
  try {
    return window.localStorage.getItem(introStorageKey) !== null;
  } catch (error) {
    return true;
  }
}

function setIntroSeen() {
  try {
    window.localStorage.setItem(introStorageKey, "true");
  } catch (error) {}
}

function getLanguage() {
  const requestedLanguage = searchParams.get("lang");
  if (supportedLanguages.includes(requestedLanguage)) return requestedLanguage;
  const storedLanguage = getStoredLanguage();
  const browserLanguage = (
    navigator.languages ? navigator.languages[0] : navigator.language || "en"
  ).split("-")[0];

  if (supportedLanguages.includes(storedLanguage)) {
    return storedLanguage;
  }

  return supportedLanguages.includes(browserLanguage) ? browserLanguage : "en";
}

function getTranslationValue(obj, path) {
  return path.split(".").reduce((acc, part) => acc && acc[part], obj);
}

function mergeLinkConfig(defaults, overrides = {}) {
  const merged = { ...defaults };

  Object.entries(overrides || {}).forEach(([key, value]) => {
    const defaultValue = merged[key];
    const shouldMerge =
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      defaultValue &&
      typeof defaultValue === "object" &&
      !Array.isArray(defaultValue);

    merged[key] = shouldMerge ? mergeLinkConfig(defaultValue, value) : value;
  });

  return merged;
}

function resolveGameHref(href) {
  if (!href) {
    return "";
  }

  if (/^https?:\/\//i.test(href)) {
    return href;
  }

  return getTranslationValue(localizedLinks, href) || "";
}

async function loadGameLanguage(language) {
  const response = await fetch(`memory-game/i18n/lang-${language}.min.json?v=${i18nCacheVersion}`);
  if (response.ok === false) throw new Error(`Unable to load game language: ${language}`);
  const data = await response.json();
  const game = data.translations?.memoryGame;
  if (!game?.settings?.title || !game.settings.sounds || !game.settings.spokenCountdown || !game.settings.resetConfirmation || !game.home?.chooseMode || !game.confirmRestart || !game.moves || !game.time || !game.locked || !game.records?.title || !game.modes?.title || !game.progress?.title || !game.progress.records || !game.about?.musicCredit || !achievementDefinitions.every(({ id }) => game.achievements?.items?.[id])) {
    throw new Error(`Incomplete game language: ${language}`);
  }
  if (!Object.keys(gameModes).every(mode => game.modes[mode]?.name && game.modes[mode]?.description) ||
    !game.modes.timeAttack.descriptionTemplate || !game.modes.limitedMoves.nameTemplate || !game.modes.limitedMoves.descriptionTemplate ||
    !["tutorial", "mistakesRemaining", "preview", "unlocked"].every(key => game.modes.memoryFlash?.[key]) || !game.modes.mistakeLimit) {
    throw new Error(`Incomplete game mode translations: ${language}`);
  }
  if (!game.shareText || !["win", "loss", "copied"].every(key => game.shareResults?.[key])) {
    throw new Error(`Incomplete share translations: ${language}`);
  }
  const pairs = [...(game.pairs || []), ...(game.rarePairs || []).map(variant => variant.pair)];
  if (!pairs.every(pair => game.comparisons?.[pair.comparison]?.title && game.comparisons[pair.comparison].description)) {
    throw new Error(`Missing comparison translation: ${language}`);
  }
  return { language, translations: data.translations };
}

async function loadTranslations() {
  const language = getLanguage();
  const [gameData, links, rules] = await Promise.all([
    loadGameLanguage(language).catch(error => {
      if (language === "en") throw error;
      return loadGameLanguage("en");
    }),
    fetch(`memory-game/data/memory-game-links.min.json?v=${i18nCacheVersion}`).then(response => response.json()).catch(() => null),
    loadSelectionRules(),
  ]);
  currentLanguage = gameData.language;
  document.documentElement.lang = currentLanguage;
  translations = gameData.translations;
  memoryGame = translations.memoryGame;
  selectionRules = rules;
  linkRegistry = links;
  localizedLinks = mergeLinkConfig(
    links?.localized?.default || {},
    links?.localized?.[currentLanguage],
  );
}

function setText(selector, value) {
  const element = document.querySelector(selector);
  if (element && value !== undefined) {
    element.textContent = value;
  }
}

function setElementText(element, value) {
  if (element && value !== undefined) {
    element.textContent = value;
  }
}

function setElementHref(element, value) {
  if (element) {
    element.href = value || "";
  }
}

function setElementHidden(element, shouldHide) {
  if (element) {
    element.hidden = shouldHide;
    element.toggleAttribute("hidden", shouldHide);
  }
}

function lockPageScroll() {
  document.documentElement.classList.add("is-modal-open");
}

function unlockPageScroll() {
  document.documentElement.classList.remove("is-modal-open");
}

function syncModalScrollLock() {
  syncModalHistory();
  refreshModalScrollLock();
}

function resetNewDialogScrollPositions() {
  for (const panel of modalPanels) {
    if (!panel) continue;
    if (panel.classList.contains("is-visible")) {
      if (!openScrollPanels.has(panel)) {
        const body = panel.querySelector(".dialog-body");
        if (body) body.scrollTop = 0;
        openScrollPanels.add(panel);
      }
    } else {
      openScrollPanels.delete(panel);
    }
  }
}

function refreshModalScrollLock() {
  resetNewDialogScrollPositions();
  const activePanel = modalLayers.sync();
  const backgroundCovered = Boolean(activePanel);
  if (gameLayout) gameLayout.inert = backgroundCovered;
  if (gameFooter) gameFooter.inert = backgroundCovered;
  document.getElementById("gameHome").inert = backgroundCovered;

  if (activePanel) {
    hideComboToast();
    spokenCountdown.stop();
    lockPageScroll();
    return;
  }

  unlockPageScroll();
}

function setActionButtonContent(button, label, iconClass) {
  if (!button) {
    return;
  }

  button.dataset.label = label || "";
  button.setAttribute("aria-label", label || "");
  button.title = label || "";

  if (!iconClass) {
    button.textContent = label || "";
    return;
  }

  button.innerHTML = `
    <i class="icon action-icon ${iconClass}" aria-hidden="true"></i>
  `;
}

function getShareIconClass() {
  const userAgent = navigator.userAgent || "";
  const platform = navigator.userAgentData?.platform || navigator.platform || "";

  if (
    /iphone|ipad|ipod/i.test(userAgent) ||
    /iphone|ipad|ipod|mac/i.test(platform)
  ) {
    return "icon-share-apple";
  }

  if (/win/i.test(platform)) {
    return "icon-share-windows";
  }

  return "icon-share-generic";
}

function readSoundEnabled() {
  try { return window.localStorage.getItem(soundStorageKey) !== "false"; }
  catch { return true; }
}

function readSpokenCountdownEnabled() {
  try { return window.localStorage.getItem(spokenCountdownStorageKey) !== "false"; }
  catch { return true; }
}

function setSpokenCountdownEnabled(enabled) {
  spokenCountdownEnabled = enabled;
  spokenCountdownToggle.checked = enabled;
  try { window.localStorage.setItem(spokenCountdownStorageKey, String(enabled)); } catch {}
  if (!enabled) spokenCountdown.stop();
}

function readMatchToastsEnabled() {
  try { return window.localStorage.getItem(matchToastsStorageKey) !== "false"; }
  catch { return true; }
}

function applyMatchToastsPreference() {
  const unavailable = gameMode === "impostor" && !homeScreen.visible;
  matchToastsToggle.disabled = unavailable;
  matchToastsToggle.checked = !unavailable && matchToastsEnabled;
  matchToastsToggle.closest(".settings-row").classList.toggle("is-unavailable", unavailable);
  const note = document.getElementById("settingsMatchToastsUnavailable");
  note.textContent = memoryGame.settings?.matchToastsUnavailable || "";
  setElementHidden(note, !unavailable);
  if (unavailable) {
    matchInsight.classList.remove("is-visible");
    if (legendToast.dataset.comparison === "true") hideLegendToast();
    return;
  }
  if (!matchToastsEnabled && (foldablePane || (!gameCompleted &&
      window.matchMedia?.("(max-width: 640px)")?.matches)) &&
      legendToast.dataset.comparison === "true") {
    hideLegendToast();
  }
}

function setMatchToastsEnabled(enabled) {
  if (gameMode === "impostor" && !homeScreen.visible) { applyMatchToastsPreference(); return; }
  matchToastsEnabled = enabled;
  applyMatchToastsPreference();
  try { window.localStorage.setItem(matchToastsStorageKey, String(enabled)); } catch {}
}

function initializeMatchToastsPreference() {
  if (foldablePane || gameMode === "impostor" || homeScreen.visible || introRunning ||
      !window.matchMedia?.("(max-width: 640px)")?.matches) return;
  try {
    if (window.localStorage.getItem(matchToastsStorageKey) !== null) return;
  } catch { return; }

  const overlaps = matchToastOverlapsCards();
  if (overlaps !== null) setMatchToastsEnabled(!overlaps);
}

function matchToastOverlapsCards() {
  const cards = [...board.querySelectorAll(".card")]
    .map(card => card.getBoundingClientRect())
    .filter(rect => rect.width > 0 && rect.height > 0);
  if (!cards.length) return null;

  // Measure this round's messages before showing anything to the player.
  // Use the final position, without the toast's entrance translation.
  const hidden = legendToast.hidden;
  const animation = legendToast.style.animation;
  const visibility = legendToast.style.visibility;
  const title = legendToastTitle.textContent;
  const text = legendToastText.textContent;
  const textNodes = legendToastText.childNodes ? [...legendToastText.childNodes] : null;
  legendToast.style.visibility = "hidden";
  legendToast.style.animation = "none";
  legendToast.hidden = false;
  let overlaps = false;
  try {
    overlaps = deck.some(card => {
      if (!card.insight) return false;
      legendToastTitle.textContent = card.insightTitle || "";
      legendToastText.textContent = card.insight;
      const toastRect = legendToast.getBoundingClientRect();
      return cards.some(rect => rectanglesOverlap(toastRect, rect));
    });
  } finally {
    legendToast.hidden = hidden;
    legendToast.style.animation = animation;
    legendToast.style.visibility = visibility;
    legendToastTitle.textContent = title;
    if (textNodes) legendToastText.replaceChildren(...textNodes);
    else legendToastText.textContent = text;
  }
  return overlaps;
}

function rectanglesOverlap(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

const horizontalFoldClearance = 12;

function fitStackedHome() {
  if (!foldableStack || !homeModes.clientWidth) return;
  const [upper, lower] = foldableStack;
  const firstMode = document.getElementById("home-classic");
  const thirdMode = document.getElementById("home-limitedMoves");
  const fourthMode = document.getElementById("home-crazyMirrors");
  const homeStyle = window.getComputedStyle(gameHome);
  // Measure the layout positions so entrance and hover motion do not shift the rows.
  const modesTop = gameHome.offsetTop + homeModes.offsetTop;
  const firstRowBottom = modesTop + firstMode.offsetTop + firstMode.offsetHeight;
  const topPadding = Math.floor(upper.bottom - upper.top - horizontalFoldClearance -
    firstRowBottom + parseFloat(homeStyle.paddingTop));
  const footerBottom = gameFooter ? gameFooter.offsetTop + gameFooter.offsetHeight : 0;
  const homeBottom = Math.max(gameHome.offsetTop + gameHome.offsetHeight, footerBottom);
  const lowerContentHeight = homeBottom - (modesTop + fourthMode.offsetTop);
  const lowerBottom = Math.min(lower.bottom, foldableViewportBottom()) -
    parseFloat(window.getComputedStyle(gameShell).paddingBottom);
  const fits = firstMode.offsetHeight > 0 && firstMode.offsetTop === thirdMode.offsetTop &&
    fourthMode.offsetTop > firstMode.offsetTop &&
    topPadding >= 4 && lower.top + horizontalFoldClearance + lowerContentHeight <= lowerBottom;
  gameHome.classList.toggle("uses-stacked-modes", fits);
  if (fits) {
    gameHome.style.setProperty("--foldable-home-start", `${topPadding}px`);
    if (gameShell.scrollTop) gameShell.scrollTop = 0;
  }
}

function fitFoldableRound() {
  if (!foldablePane || homeScreen.visible || !legendToastContainer.clientWidth) return;
  const boardTop = board.getBoundingClientRect().top;
  const boardOffset = foldableStack
    ? boardTop - gameLayout.getBoundingClientRect().top + gameLayout.offsetTop
    : boardTop - gameShell.getBoundingClientRect().top + gameShell.scrollTop;
  const shellStyle = window.getComputedStyle(gameShell);
  const padding = parseFloat(shellStyle.paddingBottom);
  const upperPane = foldableStack?.[0] ?? foldablePane;
  const visibleHeight = Math.min(upperPane.bottom, foldableViewportBottom()) - upperPane.top;
  const availableHeight = visibleHeight - boardOffset - padding;
  const gap = parseFloat(window.getComputedStyle(board).columnGap);
  const count = board.children.length;
  if (!count) return;
  const clearedImpostorBoard = board.classList.contains("is-impostor") && board.classList.contains("is-complete");
  const stackedFit = foldableStack && !clearedImpostorBoard
    ? fitStackedBoardTracks(count, boardOffset, gap, padding)
    : null;
  board.classList.toggle("uses-stacked-rows", Boolean(stackedFit));
  if (stackedFit && gameShell.scrollTop) gameShell.scrollTop = 0;
  const fit = stackedFit ?? (foldableSplit
    ? fitSplitBoardTracks(count, availableHeight, gap, shellStyle)
    : fitFoldableBoard(count, legendToastContainer.clientWidth, availableHeight, gap));
  if (fit) {
    board.style.setProperty("--foldable-card-width", `${fit.size}px`);
    board.style.setProperty("--foldable-board-columns", fit.columns);
  }
  updateFoldableMatchToast();
}

function fitStackedBoardTracks(count, boardOffset, gap, padding) {
  const [upper, lower] = foldableStack;
  const edge = horizontalFoldClearance;
  const boardTop = upper.top + boardOffset;
  const upperSpace = upper.bottom - boardTop - edge;
  const lowerSpace = Math.min(lower.bottom, foldableViewportBottom()) - lower.top - edge - padding;
  const fit = fitStackedFoldableBoard(count, legendToastContainer.clientWidth, upperSpace, lowerSpace, gap);
  if (!fit) return null;

  const { columns, rows, upperRows, size } = fit;
  const cardHeight = size * 5 / 4;
  const upperHeight = upperRows * cardHeight + (upperRows - 1) * gap;
  const boardStart = upperSpace - upperHeight;
  const divider = lower.top - upper.bottom + 2 * (edge - gap);
  board.style.setProperty("--foldable-board-top-space", `${boardStart}px`);
  board.style.setProperty("--foldable-stacked-rows",
    `repeat(${upperRows}, ${cardHeight}px) ${divider}px repeat(${rows - upperRows}, ${cardHeight}px)`);
  board.style.setProperty("--foldable-upper-board-height", `${upperHeight}px`);
  for (const [index, card] of Array.from(board.children).entries()) {
    const row = Math.floor(index / columns) + 1;
    card.style.setProperty("--foldable-card-row", row > upperRows ? row + 1 : row);
  }
  return fit;
}

function fitSplitBoardTracks(count, height, gap, shellStyle) {
  const [left, right] = foldableSplit;
  const edge = parseFloat(shellStyle.getPropertyValue("--foldable-hinge-padding"));
  const leftWidth = left.right - left.left - parseFloat(shellStyle.paddingLeft) - edge;
  const rightWidth = right.right - right.left - parseFloat(shellStyle.paddingRight) - edge;
  const fit = fitSplitFoldableBoard(count, leftWidth, rightWidth, height, gap);
  const groupWidth = columns => columns * fit.size + (columns - 1) * gap;
  const leftInset = leftWidth - groupWidth(fit.leftColumns);
  const rightInset = (rightWidth - groupWidth(fit.rightColumns)) / 2;
  const divider = rightInset + right.left - left.right + edge * 2 - gap * 2;
  board.style.setProperty("--foldable-board-start", `${leftInset}px`);
  board.style.setProperty("--foldable-board-tracks",
    `repeat(${fit.leftColumns}, ${fit.size}px) ${Math.max(0, divider)}px repeat(${fit.rightColumns}, ${fit.size}px)`);
  board.style.setProperty("--foldable-gutter-column", fit.leftColumns + 1);
  board.style.setProperty("--foldable-board-rows", fit.rows);
  return fit;
}

function foldableViewportBottom() {
  const viewport = window.visualViewport;
  return viewport ? viewport.offsetTop + viewport.height : document.documentElement.clientHeight;
}

function updateFoldableMatchToast() {
  if (!foldablePane || legendToast.hidden || legendToast.dataset.comparison !== "true") return;
  if (foldableSplit) {
    placeLegendToast(foldableMatchSlot);
    legendToastContent.setAttribute("tabindex", "0");
  } else if (legendToast.parentElement !== legendToastContainer) {
    placeLegendToast();
    legendToastContent.toggleAttribute("tabindex", false);
  }
  const previousVisibility = legendToast.style.visibility;
  legendToast.style.visibility = "hidden";
  delete legendToast.dataset.spaceSuppressed;
  const toast = legendToast.getBoundingClientRect();
  const boardRect = board.getBoundingClientRect();
  const verticalPane = foldableStack?.[board.classList.contains("uses-stacked-rows") ? 1 : 0] ?? foldablePane;
  const bottom = Math.min(verticalPane.bottom, foldableViewportBottom()) -
    parseFloat(window.getComputedStyle(gameShell).paddingBottom);
  const messagePane = foldableSplit?.[1] ?? verticalPane;
  const suppressed = !matchToastsEnabled || !toast.height || !boardRect.height ||
    rectanglesOverlap(toast, boardRect) || toast.bottom > bottom ||
    toast.top < Math.max(verticalPane.top, window.visualViewport?.offsetTop ?? 0) ||
    toast.left < messagePane.left || toast.right > messagePane.right;
  legendToast.dataset.spaceSuppressed = String(suppressed);
  legendToast.inert = suppressed;
  legendToast.style.visibility = previousVisibility;
}

const foldableLayoutObserver = typeof window.ResizeObserver === "function" ?
  new window.ResizeObserver(() => {
    if (homeScreen.visible) fitStackedHome();
    else fitFoldableRound();
  }) : null;

function applyFoldableViewport(pane, width, height, split, stacked = null) {
  const wasFoldable = Boolean(foldablePane);
  if (!pane && !wasFoldable) return;
  foldableSplit = split;
  foldableStack = stacked;
  const [left, right] = split || [];
  foldablePane = split ? {
    left: left.left, right: right.right, top: Math.max(left.top, right.top), bottom: Math.min(left.bottom, right.bottom),
  } : pane;
  const root = document.documentElement;
  root.classList.toggle("is-foldable", Boolean(pane));
  root.classList.toggle("is-side-by-side", Boolean(split));
  root.classList.toggle("is-top-and-bottom", Boolean(stacked));
  if (stacked) {
    const [upper, lower] = stacked;
    root.style.setProperty("--foldable-stack-top", `${upper.top}px`);
    root.style.setProperty("--foldable-stack-left", `${Math.max(upper.left, lower.left)}px`);
    root.style.setProperty("--foldable-stack-right", `${width - Math.min(upper.right, lower.right)}px`);
    root.style.setProperty("--foldable-stack-bottom", `${height - lower.bottom}px`);
    root.style.setProperty("--foldable-upper-height", `${upper.bottom - upper.top}px`);
    root.style.setProperty("--foldable-stack-clearance", `${horizontalFoldClearance}px`);
    root.style.setProperty("--foldable-stack-gap", `${lower.top - upper.bottom}px`);
  } else {
    board.classList.remove("uses-stacked-rows");
    gameHome.classList.remove("uses-stacked-modes");
  }
  const dialogColumns = foldableDialogColumns(split);
  root.classList.toggle("has-dual-pane-dialogs", dialogColumns > 0);
  root.classList.toggle("has-wide-dialog-panes", dialogColumns === 4);
  if (pane) {
    for (const [prefix, bounds] of [["foldable", foldablePane], ["foldable-dialog", pane]]) {
      root.style.setProperty(`--${prefix}-top`, `${bounds.top}px`);
      root.style.setProperty(`--${prefix}-right`, `${width - bounds.right}px`);
      root.style.setProperty(`--${prefix}-bottom`, `${height - bounds.bottom}px`);
      root.style.setProperty(`--${prefix}-left`, `${bounds.left}px`);
    }
    if (split) {
      root.style.setProperty("--foldable-left-pane", `${left.right - left.left}px`);
      root.style.setProperty("--foldable-hinge", `${right.left - left.right}px`);
      root.style.setProperty("--foldable-right-pane-top", `${right.top}px`);
      root.style.setProperty("--foldable-right-pane-bottom", `${height - right.bottom}px`);
    }
  }
  if (Boolean(pane) !== wasFoldable) {
    (pane ? gameHeader : legendToastContainer).append(comboToast);
    positionImpostorPanel();
    if (pane) {
      for (const target of [gameSidebar, legendToastContainer, gameHome, homeModes, gameFooter]) {
        if (target) foldableLayoutObserver?.observe(target);
      }
    } else {
      foldableLayoutObserver?.disconnect();
      if (legendToast.dataset.comparison === "true") hideLegendToast();
      if (legendToast.parentElement === foldableMatchSlot) {
        placeLegendToast();
        legendToastContent.toggleAttribute("tabindex", false);
      }
    }
  }
  updateGameTitleVisibility();
}

function readTipsEnabled() {
  try { return window.localStorage.getItem(tipsStorageKey) !== "false"; }
  catch { return true; }
}

function setTipsEnabled(enabled) {
  tipsEnabled = enabled;
  tipsToggle.checked = enabled;
  hintPressCount = 0;
  try { window.localStorage.setItem(tipsStorageKey, String(enabled)); } catch {}
  setElementHidden(hintButton, gameCompleted || !enabled);
  if (!enabled && legendToast.dataset.install === "true") hideLegendToast();
}

function readShortNamesEnabled() {
  try { return window.localStorage.getItem(shortNamesStorageKey) !== "false"; }
  catch { return true; }
}

function readMusicEnabled() {
  try { return window.localStorage.getItem(musicStorageKey) !== "false"; }
  catch { return true; }
}

function setMusicEnabled(enabled) {
  musicEnabled = enabled;
  musicToggle.checked = enabled;
  try { window.localStorage.setItem(musicStorageKey, String(enabled)); } catch {}
  if (enabled) backgroundMusic.prepare();
  else backgroundMusic.pause();
}

function applyShortNamesPreference() {
  document.documentElement.classList.toggle("use-short-card-names", shortNamesEnabled);
  shortNamesToggle.checked = shortNamesEnabled;
}

function setShortNamesEnabled(enabled) {
  shortNamesEnabled = enabled;
  applyShortNamesPreference();
  try { window.localStorage.setItem(shortNamesStorageKey, String(enabled)); } catch {}
}

function setSoundEnabled(enabled) {
  soundEnabled = enabled;
  soundToggle.checked = enabled;
  try { window.localStorage.setItem(soundStorageKey, String(enabled)); } catch {}
  if (enabled) prepareGameAudio();
  else stopGameSounds();
}

function openSettings() {
  renderGameModes();
  applyMatchToastsPreference();
  applyShortNamesPreference();
  closeLanguageMenu();
  setElementHidden(document.getElementById("resetGameError"), true);
  settingsPanel.classList.add("is-visible");
  spokenCountdownToggle.checked = spokenCountdownEnabled;
  soundToggle.checked = soundEnabled;
  tipsToggle.checked = tipsEnabled;
  musicToggle.checked = musicEnabled;
  const hardToggle = document.getElementById("hardModeToggle");
  setElementHidden(hardToggle.closest(".settings-row"), !readAchievement("master"));
  hardToggle.checked = hardModeEnabled;
  closeSettingsButton.focus();
  syncModalScrollLock();
}

function reloadAfterDataReset() {
  // Other open game tabs must discard in-memory progress too, or a later win
  // could restore achievements and discoveries that the player just erased.
  stopTimer();
  stopGameSounds();
  window.removeEventListener("beforeunload", warnBeforeLeaving);
  window.location.reload();
}

function openDataResetConfirmation() {
  pendingLanguage = null;
  pendingDataReset = true;
  renderRestartConfirmation();
  restartPanel.classList.add("is-visible");
  cancelRestartButton.focus({ preventScroll: true });
  syncModalScrollLock();
}

function resetGameData() {
  if (!pendingDataReset || !restartPanel.classList.contains("is-visible")) return;
  try {
    for (let index = window.localStorage.length - 1; index >= 0; index--) {
      const key = window.localStorage.key(index);
      if (key?.startsWith("timelessMemory") && key !== impostorTrialStorageKey) window.localStorage.removeItem(key);
    }
    // Notify other game tabs without clearing any website or third-party data.
    window.localStorage.setItem(resetStorageKey, String(Date.now()));
  } catch {
    closeRestartPanel();
    setElementText(document.getElementById("resetGameError"), memoryGame.settings.resetError);
    setElementHidden(document.getElementById("resetGameError"), false);
    return;
  }
  reloadAfterDataReset();
}

function closeSettings() {
  closeLanguageMenu();
  settingsPanel.classList.remove("is-visible");
  syncModalScrollLock();
  (gameOverPanel.classList.contains("is-visible") ? document.getElementById("tryAgainButton") : homeScreen.visible ? document.getElementById("homeSettings") : settingsButton).focus({ preventScroll: true });
}

function closeLanguageMenu() {
  languageMenu.hidden = true;
  languageButton.setAttribute("aria-expanded", "false");
}

function toggleLanguageMenu() {
  const shouldOpen = languageMenu.hidden;
  languageMenu.hidden = !shouldOpen;
  languageButton.setAttribute("aria-expanded", String(shouldOpen));
}

function setLanguage(language) {
  if (!supportedLanguages.includes(language) || language === currentLanguage) {
    closeLanguageMenu();
    return;
  }

  closeLanguageMenu();
  if (hasGameInProgress()) {
    pendingDataReset = false;
    pendingLanguage = language;
    renderRestartConfirmation();
    restartPanel.classList.add("is-visible");
    cancelRestartButton.focus({ preventScroll: true });
    syncModalScrollLock();
    return;
  }
  applyLanguageChange(language);
}

function applyLanguageChange(language) {
  // Persist only after explicit confirmation, and avoid asking again in the
  // browser's beforeunload prompt for this already-approved reload.
  confirmedLanguageReload = true;
  try {
    window.localStorage.setItem(languageStorageKey, language);
  } catch (error) {}

  updatePreferenceUrl("lang", language);
  window.location.reload();
}

function renderLanguageMenu() {
  const options = supportedLanguages.map((language) => {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "language-option";
    option.dataset.language = language;
    option.textContent = languageLabels[language] || language;
    option.setAttribute("role", "menuitemradio");
    option.setAttribute("aria-checked", String(language === currentLanguage));
    option.addEventListener("click", () => setLanguage(language));
    return option;
  });

  languageMenu.replaceChildren(...options);
}

function renderFooter() {
  if (!gameFooter) {
    return;
  }

  const text = memoryGame.footer || "";
  const link = document.createElement("button");
  link.type = "button";
  link.id = "aboutAuthorButton";
  link.setAttribute("aria-haspopup", "dialog");
  link.setAttribute("aria-controls", "aboutPanel");
  link.setAttribute("aria-label", memoryGame.about?.open || "About Federico Navarrete");
  link.addEventListener("click", openAboutPanel);
  link.textContent = "Federico Navarrete";

  gameFooter.replaceChildren();
  const parts = text.split("{author}");
  const author = document.createElement("span");
  author.className = "footer-author";
  author.append(link);

  if (parts.length > 1) {
    author.append(document.createTextNode(parts.slice(1).join("{author}")));
  }
  gameFooter.append(document.createTextNode(parts[0] || ""), author);
}

function renderAbout() {
  const copy = memoryGame.about || {};
  setElementText(document.getElementById("aboutTitle"), copy.label || "About the author");
  closeAboutButton.setAttribute("aria-label", memoryGame.close || "Close");
  const paragraphs = (copy.biography || []).map(text => {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    return paragraph;
  });
  document.getElementById("aboutBiography").replaceChildren(...paragraphs);
  const previews = {
    en: "memory-game/img/previews/mirrors_medium.webp",
    es: "memory-game/img/previews/mirrors_es_medium.webp",
    fr: "memory-game/img/previews/mirrors_fr_medium.webp"
  };
  const preview = document.getElementById("aboutBookImage");
  preview.src = previews[currentLanguage] || previews.en;
  preview.alt = copy.previewAlt || "Spanish Mirrors book preview";
  setElementText(document.getElementById("aboutEdition"), copy.edition || "English edition");
  setElementText(document.getElementById("aboutBookTitle"), copy.bookTitle || "Spanish Mirrors");
  setElementText(document.getElementById("aboutBookDescription"), copy.bookDescription || "");
  const bookUrl = getDigitalBookUrl();
  const bookLink = document.getElementById("aboutBookLink");
  bookLink.href = bookUrl;
  setElementHidden(bookLink, !bookUrl);
  setElementText(bookLink, copy[getBookstore()] || "View on Amazon");
  document.getElementById("aboutWebsites").setAttribute("aria-label", copy.websites || "Official websites");
  setElementText(document.getElementById("aboutStoriesWebsite"), copy.storiesWebsite || "Timeless Stories");
  setElementText(document.getElementById("aboutSoundCreditsTitle"), copy.soundCreditsTitle);
  const credits = soundEffectCreators.map(author => {
    const item = document.createElement("li");
    item.textContent = copy.soundCredit.replace("{author}", author);
    return item;
  });
  document.getElementById("aboutSoundCreditsList").replaceChildren(...credits);
  const comboCredits = [
    ["Benjamin Adams", "https://pixabay.com/users/benkirb-8692052/?utm_source=link-attribution&utm_medium=referral&utm_campaign=music&utm_content=268909", "https://pixabay.com/sound-effects//?utm_source=link-attribution&utm_medium=referral&utm_campaign=music&utm_content=268909"],
    ["Official Profile", "https://pixabay.com/users/universfield-28281460/?utm_source=link-attribution&utm_medium=referral&utm_campaign=music&utm_content=141291", "https://pixabay.com//?utm_source=link-attribution&utm_medium=referral&utm_campaign=music&utm_content=141291"],
  ];
  for (const [author, authorUrl, sourceUrl] of comboCredits) {
    const item = document.createElement("li");
    const authorLink = document.createElement("a");
    authorLink.textContent = author;
    authorLink.href = authorUrl;
    const sourceLink = document.createElement("a");
    sourceLink.textContent = "Pixabay";
    sourceLink.href = sourceUrl;
    for (const link of [authorLink, sourceLink]) { link.target = "_blank"; link.rel = "noopener noreferrer"; }
    for (const part of copy.comboSoundCredit.split(/(\{author\}|\{source\})/)) {
      item.append(part === "{author}" ? authorLink : part === "{source}" ? sourceLink : document.createTextNode(part));
    }
    document.getElementById("aboutSoundCreditsList").append(item);
  }
  const musicCredit = document.createElement("li");
  const authorLink = document.createElement("a");
  authorLink.textContent = "ejah_music";
  authorLink.href = "https://pixabay.com/users/ejah_music-32986949/?utm_source=link-attribution&utm_medium=referral&utm_campaign=music&utm_content=422478";
  const pixabayLink = document.createElement("a");
  pixabayLink.textContent = "Pixabay";
  pixabayLink.href = "https://pixabay.com/music//?utm_source=link-attribution&utm_medium=referral&utm_campaign=music&utm_content=422478";
  for (const link of [authorLink, pixabayLink]) { link.target = "_blank"; link.rel = "noopener noreferrer"; }
  for (const part of copy.musicCredit.split(/(\{author\}|\{source\})/)) {
    musicCredit.append(part === "{author}" ? authorLink : part === "{source}" ? pixabayLink : document.createTextNode(part));
  }
  document.getElementById("aboutSoundCreditsList").append(musicCredit);
  const backgroundCredit = document.createElement("li");
  const soundimageLink = document.createElement("a");
  soundimageLink.textContent = "www.soundimage.org";
  soundimageLink.href = "https://soundimage.org/";
  soundimageLink.target = "_blank";
  soundimageLink.rel = "noopener noreferrer";
  backgroundCredit.append(document.createTextNode(copy.backgroundMusicCredit || '“Over Ancient Waters” by Eric Matyas — '), soundimageLink);
  document.getElementById("aboutSoundCreditsList").append(backgroundCredit);
}

function openAboutPanel() {
  aboutBookTapCount = 0;
  aboutReturnFocus = document.getElementById("aboutAuthorButton");
  renderAbout();
  aboutPanel.classList.add("is-visible");

  closeAboutButton.focus({ preventScroll: true });
  syncModalScrollLock();
}

function closeAboutPanel() {
  aboutBookTapCount = 0;
  aboutPanel.classList.remove("is-visible");
  syncModalScrollLock();
  aboutReturnFocus?.focus({ preventScroll: true });
}

// TEMPORARY IMPOSTOR PLAYTEST: testing entry only; never grant entitlement,
// change isModeUnlocked(), persist the mode, or expose locked record sections.
function startImpostorPlaytest() {
  // Hidden testing access stays independent of the public two-play trial.
  impostorTrialActive = false;
  pendingImpostorPlaytest = false;
  gameMode = "impostor";
  homeScreen.hide();
  renderGameModes();
  startGame();
  focusNavigationControl(newGameButton);
}
function startImpostorTrial() {
  if (hasBookEntitlement()) { applyGameMode("impostor"); return; }
  if (!(impostorTrial.remaining() > 0)) { renderHomeScreen(); return; }
  impostorTrialActive = true;
  gameMode = "impostor";
  homeScreen.hide();
  renderGameModes();
  startGame();
  focusNavigationControl(newGameButton);
}
function handleAboutBookPlaytestTap() {
  if (!aboutPanel.classList.contains("is-visible") || modalLayers.active()?.panel !== aboutPanel) return;
  const now = Date.now();
  aboutBookTapCount = now - aboutBookLastTap <= 600 ? aboutBookTapCount + 1 : 1;
  aboutBookLastTap = now;
  if (aboutBookTapCount < 3) return;
  aboutBookTapCount = 0;
  if (!hasGameInProgress()) { startImpostorPlaytest(); return; }
  pendingHome = false;
  pendingLanguage = null;
  pendingDataReset = false;
  pendingImpostorPlaytest = true;
  renderRestartConfirmation();
  restartPanel.classList.add("is-visible");
  syncModalScrollLock();
}
document.getElementById("aboutBookImage").addEventListener("click", handleAboutBookPlaytestTap);

function applyUiCopy() {
  setElementHidden(document.getElementById("homeButton"), isEmbedded);
  renderHomeScreen();
  renderGameModes();
  setElementText(document.getElementById("tryAgainButton"), memoryGame.modes.tryAgain);
  setElementText(document.getElementById("gameOverRecordsButton"), memoryGame.records.viewRecords);
  setElementText(document.getElementById("gameOverShareButton"), memoryGame.share);
  document.getElementById("closeGameOverButton").setAttribute("aria-label", memoryGame.close);
  applyShortNamesPreference();
  setElementText(document.getElementById("winRecordsLabel"), memoryGame.records.viewRecords);
  const settingsCopy = memoryGame.settings;
  settingsButton.setAttribute("aria-label", settingsCopy.title);
  settingsButton.title = settingsCopy.title;
  setElementText(document.getElementById("settingsTitle"), settingsCopy.title);
  setElementText(document.getElementById("settingsLanguageLabel"), memoryGame.language);
  setElementText(document.getElementById("settingsSoundLabel"), settingsCopy.sounds);
  setElementText(document.getElementById("settingsSpokenCountdownLabel"), settingsCopy.spokenCountdown);
  spokenCountdownToggle.checked = spokenCountdownEnabled;
  setElementText(document.getElementById("settingsMusicLabel"), settingsCopy.music || "Background music");
  musicToggle.checked = musicEnabled;
  setElementText(document.getElementById("settingsTipsLabel"), settingsCopy.tips);
  setElementText(document.getElementById("settingsMatchToastsLabel"), settingsCopy.matchToasts);
  applyMatchToastsPreference();
  setElementText(document.getElementById("settingsShortNamesLabel"), settingsCopy.shortNames);
  setElementText(document.getElementById("settingsHardModeLabel"), settingsCopy.hardMode);
  setElementText(document.getElementById("resetGameButton"), settingsCopy.reset);
  setElementText(document.getElementById("resetGameWarning"), settingsCopy.resetWarning);
  setElementText(document.getElementById("settingsThemeLabel"), memoryGame.theme);
  setElementText(document.getElementById("themeSystemLabel"), settingsCopy.system);
  setElementText(document.getElementById("themeLightLabel"), settingsCopy.light);
  setElementText(document.getElementById("themeDarkLabel"), settingsCopy.dark);
  closeSettingsButton.setAttribute("aria-label", memoryGame.close || "Close");
  soundToggle.checked = soundEnabled;
  tipsToggle.checked = tipsEnabled;
  setElementHidden(hintButton, gameCompleted || !tipsEnabled);
  setActionButtonContent(achievementsButton, memoryGame.progress.title, "icon-trophy");
  closeAchievementsButton.setAttribute("aria-label", memoryGame.close || "Close");
  closeAchievementButton.setAttribute("aria-label", memoryGame.close || "Close");
  renderAbout();
  renderRestartConfirmation();
  const seoTitle = memoryGame.seoTitle || memoryGame.title || document.title;
  const seoDescription = memoryGame.seoDescription || memoryGame.subtitle || "";
  document.title = seoTitle;
  document.querySelector("meta[name='description']").content = seoDescription;
  document.querySelector("meta[property='og:title']").content = seoTitle;
  document.querySelector("meta[property='og:description']").content = seoDescription;
  document.querySelector("meta[property='og:url']").content = getShareUrl();
  document.querySelector("meta[property='twitter:title']").content = seoTitle;
  document.querySelector("meta[property='twitter:description']").content = seoDescription;
  document.querySelector("link[rel='canonical']").href = getShareUrl();
  document.querySelector(".game-shell").setAttribute("aria-label", memoryGame.title || "");
  setText(".game-subtitle", memoryGame.subtitle);
  renderFooter();
  setElementText(document.getElementById("newGameLabel"), memoryGame.newGame || "");
  newGameButton.setAttribute("aria-label", memoryGame.newGame || "");
  newGameButton.title = memoryGame.newGame || "";
  setActionButtonContent(languageButton, memoryGame.language || "Language", "icon-translate");
  const selectedLanguage = document.createElement("span");
  selectedLanguage.textContent = languageLabels[currentLanguage];
  languageButton.append(selectedLanguage);
  renderLanguageMenu();
  setActionButtonContent(shareButton, memoryGame.share || "", getShareIconClass());
  setActionButtonContent(hintButton, memoryGame.hint || "Hint", "icon-bulb");
  setActionButtonContent(topViewLegendsButton, memoryGame.viewLegends || "View all legends", "icon-table-eye");
  setActionButtonContent(collectionButton, memoryGame.collection?.title || "My Collection", "icon-book-open");
  setElementHidden(collectionButton, discoveries.size === 0);
  closeCollectionButton.setAttribute("aria-label", memoryGame.close || "Close");
  playAgainButton.textContent = memoryGame.playAgain || "";
  setElementText(viewLegendsButton, memoryGame.viewLegends || "View all legends");
  winShareButton.textContent = memoryGame.share || "";
  closeWinButton.setAttribute("aria-label", memoryGame.close || "Close");
  closeLegendsButton?.setAttribute("aria-label", memoryGame.close || "Close");
  closeRarityButton?.setAttribute("aria-label", memoryGame.close || "Close");
  legendToastClose.setAttribute("aria-label", memoryGame.close || "Close");
  previewRewardButton.textContent = memoryGame.previewReward || "Preview the book";
  previewRewardButton.href =
    resolveGameHref(memoryGame.previewRewardHref) || "https://bit.ly/4dyjiZz";
  getCopyButton.textContent = memoryGame.getCopy || "Get a copy of the book";
  getCopyButton.href = getDigitalBookUrl();
  setElementHidden(getCopyButton, !getCopyButton.getAttribute("href"));
  setElementText(legendsGetCopyButton, memoryGame.getCopy || "Get a copy of the book");
  setElementHref(legendsGetCopyButton, getDigitalBookUrl());
  setElementHidden(legendsGetCopyButton, !legendsGetCopyButton.getAttribute("href"));
  winTitle.textContent = memoryGame.winTitle || "";
  setElementText(legendsPanelTitle, memoryGame.legendsTitle || "");
  setElementText(legendsRarityNote, memoryGame.legendsRarityNote || "");
  setElementText(rarityPanelTitle, memoryGame.rarityInfoTitle || "Hidden Rarities");
  renderRarityPreviewList();
  document.querySelector(".status-grid").setAttribute("aria-label", memoryGame.statusLabel || "");
  setText('[data-ui-label="moves"]', memoryGame.moves);
  setText('[data-ui-label="matches"]', memoryGame.matches);
  setText('[data-ui-label="time"]', memoryGame.time);
  board.setAttribute("aria-label", memoryGame.boardLabel || "");
}

function getLegendName(key) {
  return translations?.mapLegends?.[key]?.name || key;
}

function getLegendDescription(key) {
  return translations?.mapLegends?.[key]?.desc || "";
}

function getOriginLabel(side) {
  const originLabels = {
    source: translations?.country1 || "",
    mirror: translations?.country2 || "",
    morocco: translations?.country3 || "",
    poland: translations?.country4 || "",
    ecuador: translations?.country5 || "",
    luxembourg: translations?.country6 || "",
    usa: translations?.country7 || "",
    estonia: translations?.country8 || "",
    sweden: translations?.country9 || "",
    belgium: translations?.country10 || "",
    iceland: translations?.country11 || "",
    italy: translations?.country12 || "",
    austria: translations?.country13 || "",
    turkey: translations?.country14 || "",
    india: translations?.country15 || "",
    australia: translations?.country16 || "",
    germany: translations?.country17 || "",
    uk: translations?.country18 || "",
    china: translations?.country19 || "",
    canada: translations?.country20 || "",
    japan: translations?.country21 || "",
    slovakia: translations?.country22 || "",
    czechia: translations?.country23 || "",
  };

  return originLabels[side] || "";
}

function getOriginFlag(side) {
  const label = getOriginLabel(side);
  return label.match(/[\u{1F1E6}-\u{1F1FF}]{2}/u)?.[0] || "";
}

function getPairIcon(source, mirror) {
  const pairKey = [source, mirror].sort().join("|");
  const pairIcons = {
    "blackKnight|caveOfSalamanca": "devil",
    "midnightWasherwomen|siguanaba": "masks",
    "dip|goodAndBadCadejo": "paw",
    "ghostOfSanGines|headlessPriest": "cross",
    "fleshlessWoman|girlOnTheCurve": "routes",
    "funeralCortegeOfChalchuapa|holyCompany": "candle",
    "fairJudgeOfTheNight|gaueko": "night",
    "ploranera|weepingWoman": "cry",
    "dwarf|trasgu": "wizard",
    "mulus|urco": "tomb",
    "olomegaLagoonSiren|xana": "music",
    "aishaKandisha|siguanaba": "masks",
  };

  return pairIcons[pairKey] || "masks";
}

function getPairCount() {
  return activePairs.length || (Array.isArray(memoryGame.pairs) ? memoryGame.pairs.length : 0);
}

async function loadSelectionRules() {
  const response = await fetch(`memory-game/data/memory-game.min.json?v=${i18nCacheVersion}`);
  if (response.ok === false) throw new Error("Unable to load Memory Game selection rules");
  const rules = await response.json();
  const chances = [rules.normalChances?.rare, rules.normalChances?.["ultra-rare"], rules.bonusRoundChance, rules.bonusDirectorChance, rules.directorUpgradeChance];
  if (!chances.every(value => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1) || chances[0] + chances[1] > 1) {
    throw new Error("Invalid Memory Game selection probabilities");
  }
  return rules;
}

function chooseActivePairs() {
  // Saved progress from other tabs also qualifies for Director's Cut upgrades.
  discoveries = new Set([...readDiscoveries(), ...discoveries]);
  return selectActivePairs({ memoryGame, selectionRules, discoveries, random: () => Math.random() });
}

function buildDeck() {
  const pairs = activePairs.length ? activePairs : chooseActivePairs();

  return pairs.flatMap((pair, pairIndex) => {
    const { source, mirror } = pair;
    const { title: insightTitle, description: insight } = getPairComparison(pair);
    const icon = pair.icon || getPairIcon(source, mirror);

    return [
      {
        key: source,
        pairId: `pair-${pairIndex}`,
        discoveryId: getMirrorId(pair),
        side: pair.sourceOrigin || "source",
        rarity: pair.rarity || "",
        category: pair.comparison,
        name: getLegendName(source),
        shortName: translations?.mapLegends?.[source]?.shortName,
        desc: getLegendDescription(source),
        icon,
        insightTitle,
        insight,
      },
      {
        key: mirror,
        pairId: `pair-${pairIndex}`,
        discoveryId: getMirrorId(pair),
        side: pair.mirrorOrigin || "mirror",
        rarity: pair.rarity || "",
        category: pair.comparison,
        name: getLegendName(mirror),
        shortName: translations?.mapLegends?.[mirror]?.shortName,
        desc: getLegendDescription(mirror),
        icon,
        insightTitle,
        insight,
      },
    ];
  });
}

function shuffle(items) {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function getInitials(name) {
  return name
    .replace(/^The /, "")
    .split(" ")
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function formatTime(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

// Move the same controls so visual order and keyboard order stay aligned.
function positionImpostorPanel() {
  if (!impostorRound) return;
  const panel = document.getElementById("impostorPanel");
  const parent = foldablePane || impostorControlsAboveMedia?.matches ? gameSidebar : legendToastContainer;
  if (panel.parentElement !== parent) parent.append(panel);
  updateImpostorPanel();
}

// Reserve the measured bar height outside the scrolling game area, including
// wrapped translations and the device's bottom safe area.
function updateImpostorActionSpace() {
  const panel = document.getElementById("impostorPanel");
  const height = panel.classList.contains("is-compact-action") ? Math.ceil(panel.getBoundingClientRect().height) : 0;
  document.querySelector(".game-shell").style.setProperty("--impostor-action-height", `${height}px`);
}
const impostorActionObserver = typeof window.ResizeObserver === "function"
  ? new window.ResizeObserver(updateImpostorActionSpace) : null;
impostorActionObserver?.observe(document.getElementById("impostorPanel"));

function updateImpostorPanel(key = impostorNoticeKey) {
  impostorNoticeKey = key;
  document.getElementById("impostorPanel").hidden = !impostorRound;
  document.getElementById("impostorPanel").classList.toggle("is-visible", Boolean(impostorRound));
  if (!impostorRound) {
    document.getElementById("impostorPanel").classList.remove("is-compact-action", "has-accusation");
    document.querySelector(".game-shell").classList.remove("has-impostor-action");
    updateImpostorActionSpace();
    return;
  }
  const copy = memoryGame.modes.impostor;
  const phase = gameCompleted ? "victory" : gameDefeated ? "defeat"
    : impostorRound.neutralized ? "identified" : impostorRound.suspect ? "danger" : "ready";
  document.getElementById("impostorPanel").dataset.phase = phase;
  document.getElementById("impostorStatusTitle").textContent = gameCompleted ? memoryGame.winTitle : copy.status;
  setElementHidden(document.getElementById("impostorStatusTitle"), !gameCompleted && !foldablePane && !impostorControlsAboveMedia?.matches);
  document.getElementById("impostorRulesTitle").textContent = copy.rules;
  document.getElementById("impostorRulesIntro").textContent = copy.description;
  copy.steps.forEach((step, index) => { document.getElementById(`impostorRulesStep${index + 1}`).textContent = step; });
  document.getElementById("impostorRulesRemaining").textContent = copy.remaining;
  document.getElementById("impostorRulesChances").textContent = copy.chances;
  document.getElementById("impostorRulesTime").textContent = memoryGame.time;
  document.getElementById("impostorRulesCaution").textContent = copy.caution;
  document.getElementById("closeImpostorRulesButton").setAttribute("aria-label", memoryGame.close);
  document.getElementById("impostorNotice").classList.toggle("is-important", key === "activated" || key === "discovery" || key === "identified" || impostorRound.challenge);
  const action = document.getElementById("accuseImpostor");
  action.hidden = !impostorRound.canAccuse(impostorAccusationCard) || gameDefeated || gameCompleted;
  action.disabled = lockBoard && mismatchTimer === null;
  const hasAction = !homeScreen.visible && !action.hidden && !action.disabled;
  const compactAction = !foldablePane && !impostorControlsAboveMedia?.matches && hasAction;
  document.getElementById("impostorPanel").classList.toggle("has-accusation", hasAction);
  document.getElementById("impostorPanel").classList.toggle("is-compact-action", compactAction);
  document.querySelector(".game-shell").classList.toggle("has-impostor-action", compactAction);
  const notice = document.getElementById("impostorNotice");
  const message = hasAction ? copy.suspected : (copy[key] || "").replace("{seconds}", impostorRound.timeLimitSeconds ?? "") +
    (impostorRound.challenge ? " " + copy.attempts.replace("{count}", impostorRound.attempts) : "");
  if (notice.textContent !== message) notice.textContent = message;
  const remaining = document.getElementById("impostorAccusations");
  const count = impostorRound.attempts;
  const countText = count === 1 ? copy.oneChanceRemaining : copy.chancesRemaining.replace("{count}", count ?? 0);
  if (remaining.textContent !== countText) remaining.textContent = countText;
  setElementHidden(remaining, !hasAction);
  if (action.dataset.label !== copy.accuse) setActionButtonContent(action, copy.accuse, "icon-zone-person-alert");
  updateImpostorActionSpace();
}
function accuseImpostor() {
  refreshGameTime();
  if (!impostorRound || (lockBoard && mismatchTimer === null) || gameDefeated || gameCompleted) return;
  const selected = impostorAccusationCard;
  const result = impostorRound.accuse(selected);
  if (result === null) return;
  if (!result) { endGame("impostorWrong"); updateImpostorPanel("defeat"); return; }
  window.clearTimeout(mismatchTimer);
  mismatchTimer = null;
  for (const card of board.children) {
    delete card.querySelector(".character-icon").dataset.impostorGlyph;
    if (card !== selected && card.classList.contains("is-flipped") && !card.classList.contains("is-matched")) {
      card.classList.remove("is-flipped");
      card.setAttribute("aria-label", memoryGame.hiddenCard);
    }
  }
  resetTurn();
  firstCard = selected;
  playGameSound("match");
  updateImpostorPanel("identified");
}
document.getElementById("accuseImpostor").addEventListener("click", accuseImpostor);

function updateStatus() {
  const config = gameModes[gameMode];
  const status = getModeStatus(gameModes, gameMode, { seconds: elapsedSeconds, moves, mistakes, previewRemaining, completed: gameCompleted });
  if (impostorRound?.remainingSeconds != null) {
    status.seconds = impostorRound.remainingSeconds;
    status.timeLow = !gameCompleted && status.seconds <= 5;
    status.countdown = true;
    status.timeLabel = impostorRound.discovering ? memoryGame.modes.impostor.discoveryTimeLeft : memoryGame.modes.impostor.timeLeft;
  }
  statusView.render({ mode: gameMode, config, status, copy: memoryGame, matches,
    pairCount: getPairCount(), impostorPending: Boolean(impostorRound && !impostorRound.suspect) });
  updateImpostorPanel();
}

function refreshGameTime() {
  if (previewPhase === "study") previewCountdown.refresh();
  if (!gameCompleted && !gameDefeated && !introRunning) roundClock.refresh();
}
function startTimer() {
  if (roundClock.running) return;
  beginAttempt();
  if (gameModes[gameMode].tracksTime === false) return;
  roundClock.start();
}
function stopTimer() { roundClock.stop(); spokenCountdown.stop(); cancelImpostorArrival(); }
function updateSpokenCountdown() {
  if (gameMode === "limitedMoves" && lockBoard && !gameDefeated) return;
  const config = gameModes[gameMode];
  const remaining = previewPhase === "study" ? previewRemaining
    : gameMode === "timeAttack" ? config.seconds - elapsedSeconds
    : gameMode === "limitedMoves" ? config.moves - moves : impostorRound?.remainingSeconds ?? null;
  spokenCountdown.update({ key: previewPhase === "study" ? "preview" : gameMode, remaining,
    playing: !homeScreen.visible && !introRunning && !gameCompleted && !gameDefeated && matches < getPairCount() });
}
function hasGameInProgress() {
  return !introRunning && !gameCompleted && !gameDefeated && (Boolean(previewPhase) || Boolean(firstCard) || elapsedSeconds > 0 || moves > 0 || matches > 0);
}

function warnBeforeLeaving(event) {
  if (confirmedLanguageReload || !hasGameInProgress()) {
    return;
  }

  event.preventDefault();
  event.returnValue = "";
}

function createCard(character, index) {
  const card = document.createElement("button");
  card.className = "card";
  card.type = "button";
  card.dataset.pairId = character.pairId;
  card.dataset.icon = character.icon;
  card.dataset.discoveryId = character.discoveryId || "";
  card.dataset.character = character.name;
  card.dataset.revealedLabel = [character.name, getOriginLabel(character.side)].filter(Boolean).join(". ");
  card.dataset.description = character.desc || "";
  card.dataset.insightTitle = character.insightTitle || "";
  card.dataset.insight = character.insight || "";
  card.dataset.rarity = character.rarity || "";
  if (character.category) card.dataset.category = character.category;
  card.setAttribute("aria-label", memoryGame.hiddenCard || "");
  const nameContent = character.shortName
    ? `<span class="character-name-full">${character.name}</span><span class="character-name-short">${character.shortName}</span>`
    : character.name;

  card.innerHTML = `
    <span class="card-inner">
      <span class="card-face card-back" aria-hidden="true">
        <span>TS</span>
      </span>
      <span class="card-face card-front">
        <span class="character-mark">
          <i class="icon character-icon icon-${character.icon}" aria-hidden="true"></i>
          <span class="character-flag" aria-hidden="true">${getOriginFlag(character.side)}</span>
        </span>
        <span class="character-title">
          <span class="character-name">${nameContent}</span>
        </span>
        <span class="character-origin"><span class="character-origin-text">${getOriginLabel(character.side).replace(getOriginFlag(character.side), "").trim()}</span> <span class="character-origin-flag">${getOriginFlag(character.side)}</span></span>
      </span>
    </span>
  `;

  card.addEventListener("click", () => flipCard(card));
  card.dataset.index = index;
  return card;
}

function hideComboToast() {
  window.clearTimeout(comboToastTimer);
  comboToastTimer = null;
  comboToast.hidden = true;
}

function resetCombo(hideToast = true) {
  activeCombo = bestCombo = 0;
  if (hideToast) hideComboToast();
}

function showComboToast() {
  hideComboToast();
  comboToast.textContent = memoryGame.comboMultiplier.replace("{count}", activeCombo);
  comboToast.dataset.tier = activeCombo >= 10 ? "perfect" : activeCombo >= 5 ? "super" : "normal";
  comboToast.hidden = false;
  comboToastTimer = window.setTimeout(hideComboToast, 700);
  playGameSound(activeCombo >= 10 ? "combo10" : activeCombo >= 5 ? "combo5" : "combo");
}

function resetTurn() {
  impostorAccusationCard = null;
  firstCard = null;
  secondCard = null;
  lockBoard = false;
}

function hideOpenCards() {
  mismatchTimer = null;
  if (gameCompleted || gameDefeated || !firstCard || !secondCard) return;
  refreshGameTime();
  if (gameDefeated) return;
  firstCard.classList.remove("is-flipped");
  secondCard.classList.remove("is-flipped");
  firstCard.setAttribute("aria-label", memoryGame.hiddenCard || "");
  secondCard.setAttribute("aria-label", memoryGame.hiddenCard || "");
  resetTurn();
  if (impostorRound?.takeShuffle()) {
    shuffleUnmatchedCards(); updateImpostorPanel("reshuffle");
  } else updateImpostorPanel();
  endChallengeIfNeeded(true);
  updateSpokenCountdown();
}

function cancelImpostorArrival() {
  impostorArrivalRun++;
  window.clearTimeout(impostorArrivalTimer);
  impostorArrivalTimer = null;
  board.classList.remove("is-impostor-arriving");
}

function startImpostorArrival() {
  cancelImpostorArrival();
  const run = impostorArrivalRun;
  const round = impostorRound;
  board.classList.add("is-impostor-arriving");
  const complete = () => {
    if (run !== impostorArrivalRun || round !== impostorRound || gameCompleted || gameDefeated) return;
    impostorArrivalTimer = null;
    board.classList.remove("is-impostor-arriving");
    if (round.startDiscovery()) {
      updateStatus();
      updateImpostorPanel("discovery");
      updateSpokenCountdown();
    }
  };
  if (typeof board.getAnimations === "function") {
    // Wait for finite entrance/flip transitions; ignore ordinary infinite icon loops.
    const animations = board.getAnimations({ subtree: true }).filter(animation =>
      Number.isFinite(animation.effect?.getComputedTiming().endTime));
    Promise.allSettled(animations.map(animation => animation.finished)).then(complete);
  } else {
    // Older engines: the existing entrance lasts 1100ms, including reduced motion.
    impostorArrivalTimer = window.setTimeout(complete, 1100);
  }
}

function markMatch() {
  if (gameCompleted || gameDefeated || introRunning || !firstCard || !secondCard || firstCard === secondCard ||
      firstCard.dataset.pairId !== secondCard.dataset.pairId ||
      firstCard.classList.contains("is-matched") || secondCard.classList.contains("is-matched")) return;
  const specialDiscovery = firstCard.dataset.discoveryId && firstCard.dataset.rarity && !discoveries.has(firstCard.dataset.discoveryId);
  // The final pair gets immediate victory feedback instead of another effect.
  if (matches + 1 < getPairCount()) {
    if (specialDiscovery) playGameSound("discovery", firstCard.dataset.rarity === "ultra-rare" ? 1.25 : 1);
    else playGameSound("match");
  }
  firstCard.classList.add("is-matched");
  secondCard.classList.add("is-matched");
  matches += 1;
  const impostorActivated = impostorRound?.activate(matches,
    [...board.children].filter(card => !card.classList.contains("is-matched")));
  if (impostorActivated) {
    lastImpostorVariationIndex = impostorRound.variation.index;
    impostorRound.suspect.querySelector(".character-icon").dataset.impostorGlyph = impostorRound.variation.glyph;
    startImpostorArrival();
  }
  activeCombo += 1;
  bestCombo = Math.max(bestCombo, activeCombo);
  if (activeCombo >= 2) showComboToast();
  updateStatus();

  if (matches === getPairCount()) {
    stopTimer();
    gameCompleted = true;
    captureShareResult("win");
    const previousMatchStats = readChallengeStats().matchStats;
    progressStore.completeMatchStats(activePairs);
    updateStatus();
    finishChallenge(true);
    saveCompletedPerformance();
    renderCompletedPerformance();
    playGameSound("victory");
    if (window.matchMedia?.("(max-width: 640px)")?.matches) hideLegendToast();
    saveCompletedDiscoveries();
    board.classList.add("is-complete");
    setTopLegendActionVisibility(true);
    setPreviewRewardVisibility(gameModes[gameMode].tracksTime !== false && elapsedSeconds < previewRewardThresholdSeconds);
    if (impostorRound) updateImpostorPanel("victory");
    winMessage.textContent = (memoryGame.win || "")
      .replace("{pairs}", getPairCount());
    winPanel.classList.add("is-visible");
    closeWinButton.focus();
    evaluateAchievements(true);
    saveComboAchievements();
    resetCombo(false);
    queueOptionalAchievements(previousMatchStats);
    showNextAchievement();
    syncModalScrollLock();
  }

  showMatchInsight(firstCard);
  resetTurn();
  updateImpostorPanel(impostorActivated ? "activated" : impostorNoticeKey);
  endChallengeIfNeeded(true);
  updateSpokenCountdown();
  if (!gameCompleted && gameModes[gameMode].shuffleAfterMatch) shuffleUnmatchedCards();
  if (!gameCompleted && gameModes[gameMode].matchSettleMs) {
    lockBoard = true;
    const runId = tutorialRunId;
    turnSettleTimer = window.setTimeout(() => {
      if (runId !== tutorialRunId) return;
      turnSettleTimer = null; lockBoard = false;
    },
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? 0 : gameModes[gameMode].matchSettleMs);
  }
}

function shuffleUnmatchedCards() {
  const cards = [...board.children];
  const unmatched = cards.filter(card => !card.classList.contains("is-matched"));
  if (unmatched.length < 2) return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const positions = new Map(unmatched.map(card => [card, card.getBoundingClientRect?.()]));
  const focused = document.activeElement;
  lockBoard = true;
  board.replaceChildren(...shuffleRemainingCards(cards, card => card.classList.contains("is-matched")));
  [...board.children].forEach((card, index) => { card.dataset.index = index; });
  if (foldableStack) fitFoldableRound();
  if (cards.includes(focused)) focused.focus({ preventScroll: true });
  for (const card of unmatched) {
    card.classList.add("is-shuffling");
    const before = positions.get(card);
    const after = card.getBoundingClientRect?.();
    if (!reduced && before && after && card.animate) {
      shuffleAnimations.push(card.animate([
        { transform: `translate(${before.left - after.left}px, ${before.top - after.top}px)`, opacity: 0.55 },
        { transform: "translate(0, 0)", opacity: 1 }
      ], { duration: 650, easing: "ease-in-out" }));
    }
  }
  shuffleTimer = window.setTimeout(() => {
    shuffleTimer = null;
    unmatched.forEach(card => card.classList.remove("is-shuffling"));
    shuffleAnimations = [];
    lockBoard = false;
  }, reduced ? 180 : 650);
}

function showMatchInsight(card, userSelected = false) {
  if (impostorRound) {
    matchInsight.classList.remove("is-visible");
    return;
  }
  const isMobile = window.matchMedia?.("(max-width: 640px)")?.matches;
  if (foldablePane && !gameCompleted) {
    matchInsight.classList.remove("is-visible");
    if (matchToastsEnabled && card.dataset.insight &&
        (foldableSplit || legendToast.hidden || legendToast.dataset.comparison === "true")) {
      showToast(card.dataset.insightTitle || "", card.dataset.insight || "");
      legendToast.dataset.comparison = "true";
      fitFoldableRound();
    }
    return;
  }
  const showComparison = !isMobile || matchToastsEnabled || userSelected;
  matchInsight.classList.toggle("is-in-progress", !gameCompleted);
  matchInsightTitle.textContent = card.dataset.insightTitle || "";
  matchInsightText.textContent = card.dataset.insight || "";
  matchInsight.classList.toggle(
    "is-visible",
    showComparison && Boolean(card.dataset.insightTitle || card.dataset.insight),
  );
  if (!gameCompleted && showComparison && isMobile) {
    showToast(card.dataset.insightTitle || "", card.dataset.insight || "");
    legendToast.dataset.comparison = "true";
  }
}

function createLegendCell(characterKey, side) {
  const cell = document.createElement("article");
  cell.className = "legend-cell";
  const name = getLegendName(characterKey);
  const description = getLegendDescription(characterKey);

  cell.innerHTML = `
    <span class="legend-copy">
      <strong>${name}</strong>
      <span>${getOriginLabel(side)}</span>
      <p>${description}</p>
    </span>
  `;

  return cell;
}

function renderLegendsList(pairs = activePairs.length ? activePairs : chooseActivePairs(), detailPair = null) {
  setElementText(legendsPanelTitle, detailPair ? getPairComparison(detailPair).title : memoryGame.legendsTitle || "");
  setElementHidden(legendsPanelTitle, false);
  setElementHidden(document.getElementById("legendsFooter"), detailPair?.rarity === "ultra-rare");
  setElementHidden(legendsRarityNote, Boolean(detailPair));
  const rows = pairs.map((pair) => {
    const { source, mirror } = pair;
    const { title: insightTitle, description: insight } = getPairComparison(pair);
    const row = document.createElement("section");
    const icon = pair.icon || getPairIcon(source, mirror);
    row.className = "legend-row";
    row.dataset.rarity = pair.rarity || "";
    row.dataset.category = pair.comparison;
    const category = document.createElement("header");
    category.className = "legend-category";
    category.innerHTML = `
      <span class="legend-mark">
        <i class="icon character-icon icon-${icon}" aria-hidden="true"></i>
      </span>
      ${detailPair ? "" : `<strong>${insightTitle || ""}</strong>`}
      <span>${insight || ""}</span>
    `;
    row.append(
      category,
      createLegendCell(source, pair.sourceOrigin || "source"),
      createLegendCell(mirror, pair.mirrorOrigin || "mirror"),
    );
    return row;
  });

  legendsList?.replaceChildren(...rows);
}

function renderRarityPreviewList(rarity = null) {
  if (!rarityPreviewList) {
    return;
  }

  const items = Array.isArray(memoryGame.rarityInfoCards) ? memoryGame.rarityInfoCards : [];
  const cards = items.filter((item) => rarity === null || (item.rarity || "") === rarity).map((item) => {
    const card = document.createElement("article");
    card.className = "rarity-preview-card";
    card.dataset.rarity = item.rarity || "";
    card.setAttribute("aria-label", [item.title, item.label].filter(Boolean).join(". "));
    card.innerHTML = `
      <span class="character-mark">
        <i class="icon character-icon icon-${item.icon || "book"}" aria-hidden="true"></i>
      </span>
      <h3>${item.title || ""}</h3>
      <strong>${item.label || ""}</strong>
      <p>${item.description || ""}</p>
    `;
    return card;
  });

  rarityPreviewList.replaceChildren(...cards);
  rarityPreviewList.classList.toggle("is-single", rarity !== null);
}

function openRarityPanel(rarity = null, trigger = null) {
  modalRarity = rarity;
  renderRarityPreviewList(rarity);
  collectionRarityTrigger = trigger;
  if (trigger) {
    collectionPanel.inert = true;
    collectionPanel.setAttribute("aria-modal", "false");
  }
  rarityPanel?.classList.add("is-visible");
  syncModalScrollLock();
}

function closeRarityPanel() {
  const trigger = collectionRarityTrigger;
  collectionRarityTrigger = null;
  modalRarity = null;
  rarityPanel?.classList.remove("is-visible");
  syncModalScrollLock();
  restoreCollectionRarityFocus(trigger);
}

function restoreCollectionRarityFocus(trigger) {
  if (trigger && modalLayers.active()?.panel === collectionPanel) {
    (trigger.isConnected === false ? closeCollectionButton : trigger).focus({ preventScroll: true });
  }
}

function updateGameTitleVisibility() {
  if (homeScreen.visible) {
    fitStackedHome();
    return;
  }
  // Measure with the title present, so resize checks remain stable.
  gameHeader.classList.remove("is-title-hidden");
  if (foldablePane) {
    fitFoldableRound();
    return;
  }
  if (introRunning) return;
  const overlaps = window.matchMedia?.("(max-width: 640px)")?.matches && matchToastOverlapsCards();
  gameHeader.classList.toggle("is-title-hidden", Boolean(overlaps));
}

function hideLegendToast() {
  selectedStory.classList.remove("is-visible");
  legendToast.hidden = true;
  legendToast.inert = true;
  delete legendToast.dataset.spaceSuppressed;
  // Preserve the toast's layout and typography until its exit fade completes.
  if (toastTimer) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
}

function placeLegendToast(container = legendToastContainer) {
  if (container && legendToast.parentElement !== container) {
    container.insertBefore(legendToast, container.firstElementChild);
  }
}

function showToast(title, text, emphasis = "", underline = "") {
  placeLegendToast();
  legendToast.dataset.install = "false";
  legendToastContent.toggleAttribute("role", false);
  legendToastContent.toggleAttribute("tabindex", false);
  if (!text) {
    hideLegendToast();
    return;
  }

  legendToastTitle.textContent = title || "";
  legendToast.dataset.comparison = "false";
  delete legendToast.dataset.spaceSuppressed;
  const content = [];
  let remaining = text;
  if (emphasis && remaining.startsWith(emphasis)) {
    const opening = document.createElement("b");
    opening.textContent = emphasis;
    content.push(opening);
    remaining = remaining.slice(emphasis.length);
  }
  if (underline && remaining.endsWith(underline)) {
    content.push(document.createTextNode(remaining.slice(0, -underline.length)));
    const ending = document.createElement("u");
    ending.textContent = underline;
    content.push(ending);
  } else {
    content.push(document.createTextNode(remaining));
  }
  legendToastText.replaceChildren(...content);
  legendToastContent.scrollTop = 0;
  legendToast.inert = false;
  legendToast.hidden = false;
  legendToast.dataset.tutorial = String(introRunning);
  legendToastClose.hidden = introRunning;

  if (toastTimer) {
    window.clearTimeout(toastTimer);
  }

  // The tutorial owns its hint until the demonstration finishes or is reset.
  toastTimer = introRunning ? null : window.setTimeout(hideLegendToast, 5200);
}

function showIosInstallToast(instructions = false) {
  if ((!instructions && iosInstallSuggested) || !isIos() || isEmbedded || introRunning || !tipsEnabled || navigator.standalone ||
      window.matchMedia?.("(display-mode: standalone)")?.matches) return;
  const copy = memoryGame.iosInstall;
  showToast(copy.title, instructions ? copy.instructions : copy.suggestion);
  if (instructions) {
    const [before, after] = copy.instructions.split("{shareIcon}");
    const icon = document.createElement("i");
    icon.className = "icon icon-share-apple";
    icon.setAttribute("aria-hidden", "true");
    legendToastText.replaceChildren(document.createTextNode(before), icon, document.createTextNode(after));
  }
  // The normal toast lives in the board, which is hidden on the Home screen.
  document.querySelector(".game-shell").append(legendToast);
  legendToast.dataset.install = "true";
  iosInstallSuggested = true;
  if (!instructions) {
    legendToastContent.setAttribute("role", "button");
    legendToastContent.setAttribute("tabindex", "0");
  }
}

function showLegendToast(card) {
  if (window.matchMedia?.("(min-width: 1024px) and (min-height: 600px) and (orientation: landscape)")?.matches) {
    hideLegendToast();
    selectedStoryTitle.textContent = card.dataset.character || "";
    selectedStoryText.textContent = card.dataset.description || "";
    selectedStory.classList.toggle("is-visible", Boolean(card.dataset.description));
    return;
  }
  showToast(card.dataset.character || "", card.dataset.description || "");
}

function setPreviewRewardVisibility(shouldShow) {
  previewRewardButton.hidden = !shouldShow;
  previewRewardButton.toggleAttribute("hidden", !shouldShow);
}

function setTopLegendActionVisibility(shouldShow) {
  setElementHidden(hintButton, shouldShow || !tipsEnabled);
  setElementHidden(topViewLegendsButton, !shouldShow);
  if (shouldShow && foldablePane) hideLegendToast();
}

function flipCard(card) {
  refreshGameTime();
  if (gameDefeated) return;
  if (introRunning || previewPhase) {
    return;
  }

  if (card.classList.contains("is-matched")) {
    showMatchInsight(card, true);
    if (gameCompleted) {
      showLegendToast(card);
    }
    return;
  }

  if (gameCompleted || lockBoard || card === firstCard) {
    return;
  }

  prepareGameAudio();
  startTimer();
  card.classList.add("is-flipped");
  card.setAttribute("aria-label", card.dataset.revealedLabel);

  const remainingCount = [...board.children].filter(item => !item.classList.contains("is-matched")).length;
  const encounter = impostorRound?.reveal(card, remainingCount);
  impostorAccusationCard = card;
  if (encounter === "challenge" || (remainingCount === 2 && impostorRound?.canAccuse(card))) {
    // With only the affected pair left, flipping switches the accusation target.
    // Inspection is not a failed match; the accusation commits the final decision.
    if (firstCard) {
      firstCard.classList.remove("is-flipped");
      firstCard.setAttribute("aria-label", memoryGame.hiddenCard);
    }
    firstCard = card;
    updateImpostorPanel("challenge");
    return;
  }
  if (!firstCard) {
    firstCard = card;
    updateImpostorPanel(encounter || impostorNoticeKey);
    return;
  }

  secondCard = card;
  lockBoard = true;
  moves += 1;
  updateStatus();

  if (impostorRound?.encounterPair(firstCard, secondCard, remainingCount)) {
    activeCombo = 0;
    hideComboToast();
    updateImpostorPanel("encounter");
    updateStatus();
    mismatchTimer = window.setTimeout(hideOpenCards, mismatchFlipBackDelayMs);
    return;
  }
  if (firstCard.dataset.pairId === secondCard.dataset.pairId && !impostorRound?.blocksMatch(firstCard, secondCard)) {
    markMatch();
    return;
  }

  activeCombo = 0;
  hideComboToast();
  if (impostorRound?.miss()) {
    endGame("impostorExhausted"); updateImpostorPanel("defeat"); return;
  }
  updateImpostorPanel();
  if (gameModes[gameMode].maxMistakes != null) {
    mistakes += 1;
    updateStatus();
    endChallengeIfNeeded(false);
    if (gameDefeated) return;
  }
  mismatchTimer = window.setTimeout(hideOpenCards, mismatchFlipBackDelayMs);
  updateImpostorPanel();
}

function newGame({ startPreview = !homeScreen.visible } = {}) {
  if (gameMode === "impostor" && impostorTrialActive && !hasBookEntitlement() && !impostorTrial.consume()) {
    showHome();
    return false;
  }
  cancelImpostorArrival();
  impostorAccusationCard = null;
  pendingImpostorPlaytest = false;
  resetCombo();
  spokenCountdown.reset();
  previewCountdown.cancel();
  window.clearTimeout(previewFlipTimer);
  window.clearTimeout(turnSettleTimer);
  previewFlipTimer = turnSettleTimer = null;
  previewPhase = previewRemaining = null;
  mistakes = 0;
  window.clearTimeout(shuffleTimer);
  shuffleTimer = null;
  shuffleAnimations.forEach(animation => animation.cancel());
  shuffleAnimations = [];
  window.clearTimeout(mismatchTimer);
  mismatchTimer = null;
  gameDefeated = false;
  attemptStarted = false;
  attemptHardMode = false;
  attemptFinished = false;
  roundClock.reset();
  pendingDataReset = false;
  stopGameSounds();
  tutorialRunId += 1;
  hintPressCount = 0;
  stopTimer();
  introRunning = false;
  firstCard = null;
  secondCard = null;
  lockBoard = false;
  moves = 0;
  matches = 0;
  elapsedSeconds = 0;
  gameCompleted = false;
  completedPerformance = null;
  shareResult = null;
  renderCompletedPerformance();
  impostorRound = gameMode === "impostor" ? createImpostorRound(Math.random, lastImpostorVariationIndex, () => Date.now()) : null;
  impostorNoticeKey = "ready";
  board.classList.toggle("is-impostor", Boolean(impostorRound));
  if (impostorRound) {
    board.style.setProperty("--impostor-bg", impostorRound.palette[0]);
    board.style.setProperty("--impostor-ink", impostorRound.palette[1]);
    board.style.setProperty("--impostor-border", impostorRound.border);
  }
  activePairs = chooseActivePairs();
  board.classList.remove("is-complete", "is-intro", "is-flash-preview", "is-impostor-arriving");
  matchInsight.classList.remove("is-visible");
  matchInsightTitle.textContent = "";
  matchInsightText.textContent = "";
  modalPanels.filter(panel => panel !== achievementPanel).forEach(panel => panel?.classList.remove("is-visible", "is-collection-detail"));
  collectionPanel.inert = false;
  collectionPanel.setAttribute("aria-modal", "true");
  collectionDetailTrigger = null;
  collectionRarityTrigger = null;
  modalDetailPair = null;
  modalRarity = null;
  syncModalScrollLock();
  setTopLegendActionVisibility(false);
  setPreviewRewardVisibility(false);
  hideLegendToast();
  winMessage.textContent = "";
  updateStatus();

  deck = shuffle(buildDeck());
  renderLegendsList();
  board.replaceChildren(...deck.map(createCard));
  positionImpostorPanel();
  if (impostorRound) gameLayout.scrollTop = 0;
  updateGameTitleVisibility();
  initializeMatchToastsPreference();
  applyMatchToastsPreference();
  if (startPreview && gameModes[gameMode].previewSeconds) startMemoryPreview();
  showNextAchievement();
}

function startMemoryPreview() {
  spokenCountdown.reset();
  previewPhase = "study";
  lockBoard = true;
  board.classList.add("is-flash-preview");
  for (const card of board.children) {
    card.classList.add("is-flipped");
    card.disabled = true;
    card.setAttribute("aria-label", card.dataset.revealedLabel);
  }
  previewCountdown.start(gameModes[gameMode].previewSeconds);
  let seen = false;
  try { seen = Boolean(window.localStorage.getItem(flashIntroStorageKey)); } catch {}
  if (!seen) showMemoryFlashTutorial();
}

function showMemoryFlashTutorial() {
  matchInsightTitle.textContent = memoryGame.modes.memoryFlash.name;
  matchInsightText.textContent = memoryGame.modes.memoryFlash.tutorial;
  matchInsight.classList.remove("is-in-progress");
  matchInsight.classList.add("is-visible");
}

function finishMemoryPreview() {
  if (previewPhase !== "study") return;
  previewPhase = "hiding";
  board.classList.remove("is-flash-preview");
  for (const card of board.children) {
    card.classList.remove("is-flipped");
    card.setAttribute("aria-label", memoryGame.hiddenCard);
  }
  hideLegendToast();
  matchInsight.classList.remove("is-visible");
  const runId = tutorialRunId;
  previewFlipTimer = window.setTimeout(() => {
    if (runId === tutorialRunId) releaseMemoryPreview();
  }, window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? 0 : gameModes[gameMode].matchSettleMs);
}

function releaseMemoryPreview() {
  previewFlipTimer = null;
  previewPhase = previewRemaining = null;
  lockBoard = false;
  for (const card of board.children) card.disabled = false;
  try { window.localStorage.setItem(flashIntroStorageKey, "true"); } catch {}
  updateStatus();
  showNextAchievement();
}

function wait(ms) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function restartGame() {
  pendingHome = false;
  pendingLanguage = null;
  pendingDataReset = false;
  renderRestartConfirmation();
  if (hasGameInProgress()) {
    restartPanel.classList.add("is-visible");
    cancelRestartButton.focus({ preventScroll: true });
    syncModalScrollLock();
    return;
  }
  startFreshGame();
}

function closeRestartPanel() {
  const returnToPlaytestImage = pendingImpostorPlaytest;
  pendingImpostorPlaytest = false;
  const returnToHomeButton = pendingHome;
  pendingHome = false;
  const returnToLanguage = pendingLanguage !== null && settingsPanel.classList.contains("is-visible");
  const returnToReset = pendingDataReset && settingsPanel.classList.contains("is-visible");
  pendingLanguage = null;
  pendingDataReset = false;
  restartPanel.classList.remove("is-visible");
  syncModalScrollLock();
  (returnToPlaytestImage ? closeAboutButton : returnToHomeButton ? document.getElementById("homeButton") : returnToReset ? document.getElementById("resetGameButton") : returnToLanguage ? languageButton : newGameButton).focus({ preventScroll: true });
}

function renderRestartConfirmation() {
  if (pendingHome) {
    setElementText(document.getElementById("restartTitle"), memoryGame.home.leaveRound);
    setElementText(document.getElementById("restartMessage"), memoryGame.confirmRestart);
    setElementText(cancelRestartButton, memoryGame.keepPlaying);
    setElementText(document.getElementById("confirmRestartButton"), memoryGame.home.returnToModes);
    return;
  }
  if (pendingDataReset) {
    setElementText(document.getElementById("restartTitle"), memoryGame.settings.reset);
    setElementText(document.getElementById("restartMessage"), memoryGame.settings.resetConfirmation);
    setElementText(cancelRestartButton, memoryGame.settings.resetCancel);
    setElementText(document.getElementById("confirmRestartButton"), memoryGame.settings.reset);
    return;
  }
  setElementText(document.getElementById("restartTitle"), pendingLanguage ? memoryGame.language || "Language" : memoryGame.startOver || "Start over?");
  setElementText(document.getElementById("restartMessage"), pendingLanguage
    ? memoryGame.confirmLanguageChange || "Change language? Your progress in this round will be lost."
    : memoryGame.confirmRestart || "Your progress in this round will be lost.");
  setElementText(cancelRestartButton, memoryGame.keepPlaying || "Keep playing");
  setElementText(document.getElementById("confirmRestartButton"), pendingLanguage ? memoryGame.changeLanguage || "Change language" : memoryGame.newGame || "New game");
}

function confirmRestartAction() {
  if (pendingHome) showHome();
  else if (pendingDataReset) resetGameData();
  else if (pendingLanguage) applyLanguageChange(pendingLanguage);
  else if (pendingImpostorPlaytest) startImpostorPlaytest();
  else startFreshGame();
}

function startFreshGame() {
  homeScreen.hide();
  pendingLanguage = null;
  if (newGame() === false) return;
  // Reset an already-scrolled board after its previous match description and
  // dialogs disappear. Preserve the user's scroll position on ordinary resume.
  focusNavigationControl(newGameButton);
  window.scrollTo({ top: 0, left: 0, behavior: "auto" });
}

async function runIntroTutorial() {
  cancelImpostorArrival();
  impostorRound = null;
  impostorAccusationCard = null;
  board.classList.remove("is-impostor", "is-impostor-arriving");
  updateImpostorPanel();
  const crazy = Boolean(gameModes[gameMode].shuffleAfterMatch);
  const challengeIntroKey = challengeIntroStorageKeys[gameMode];
  if (introRunning) return;
  const runId = ++tutorialRunId;
  hintPressCount = 0;
  stopTimer();
  introRunning = true;
  updateGameTitleVisibility();
  firstCard = null;
  secondCard = null;
  lockBoard = true;
  moves = 0;
  matches = 0;
  elapsedSeconds = 0;
  gameCompleted = false;
  activePairs = [];
  board.classList.remove("is-complete");
  board.classList.add("is-intro");
  matchInsight.classList.remove("is-visible");
  matchInsightTitle.textContent = "";
  matchInsightText.textContent = "";
  winPanel.classList.remove("is-visible");
  legendsPanel?.classList.remove("is-visible");
  rarityPanel?.classList.remove("is-visible");
  syncModalScrollLock();
  setTopLegendActionVisibility(false);
  setPreviewRewardVisibility(false);
  winMessage.textContent = "";
  updateStatus();

  const tutorialCards = [
    {
      key: "introLegend1",
      pairId: "intro-pair",
      side: "source",
      name: memoryGame.introLegend1 || "Legend 1",
      desc: "",
      icon: "book",
      rarity: "tutorial",
    },
    {
      key: "introLegend2",
      pairId: "intro-pair",
      side: "mirror",
      name: memoryGame.introLegend2 || "Legend 2",
      desc: "",
      icon: "book",
      rarity: "tutorial",
    },
  ];

  if (crazy) tutorialCards.push(
    { ...tutorialCards[0], pairId: "intro-other" },
    { ...tutorialCards[1], pairId: "intro-other" }
  );
  board.replaceChildren(...tutorialCards.map(createCard));
  const cards = [...board.querySelectorAll(".card")];
  if (crazy || challengeIntroKey) showModeHelp(true);
  else showToast(memoryGame.hint || "Hint", memoryGame.hintText || "Pay attention to the icons.", memoryGame.hintEmphasis, memoryGame.hintUnderline);

  await wait(1000);
  if (runId !== tutorialRunId) return;
  cards[0]?.classList.add("is-flipped");
  cards[0]?.setAttribute("aria-label", cards[0].dataset.revealedLabel);
  await wait(1200);
  if (runId !== tutorialRunId) return;
  cards[1]?.classList.add("is-flipped");
  cards[1]?.setAttribute("aria-label", cards[1].dataset.revealedLabel);
  await wait(800);
  if (runId !== tutorialRunId) return;
  cards.slice(0, 2).forEach((card) => card.classList.add("is-matched"));
  if (crazy) shuffleUnmatchedCards();
  // Leave the matched cards visible while the player finishes reading.
  await wait(crazy || challengeIntroKey ? 6000 : 3500);
  if (runId !== tutorialRunId) return;

  setIntroSeen();
  if (challengeIntroKey) { try { window.localStorage.setItem(challengeIntroKey, "true"); } catch {} }
  if (crazy) { try { window.localStorage.setItem(crazyIntroStorageKey, "true"); } catch {} }
  introRunning = false;
  lockBoard = false;
  newGame();
  showIosInstallToast();
}

function closeImpostorRules() {
  if (impostorRulesPanel.classList.contains("is-visible")) {
    try { window.localStorage.setItem(impostorIntroStorageKey, "true"); } catch {}
  }
  impostorRulesPanel.classList.remove("is-visible");
  syncModalScrollLock();
  hintButton.focus({ preventScroll: true });
}
document.getElementById("closeImpostorRulesButton").addEventListener("click", closeImpostorRules);
impostorRulesPanel.addEventListener("click", event => { if (event.target === impostorRulesPanel) closeImpostorRules(); });

function showImpostorTutorial() {
  impostorRulesPanel.classList.add("is-visible");
  syncModalScrollLock();
}

function showModeHelp(tutorial = false) {
  const modeCopy = memoryGame.modes[gameMode];
  const text = modeCopy[tutorial || gameMode === "crazyMirrors" ? "tutorial" : "hint"];
  if (text) {
    const mode = gameModes[gameMode];
    showToast(tutorial ? document.getElementById(`home-${gameMode}-name`).textContent : memoryGame.hint,
      text.replaceAll("{seconds}", mode.seconds).replaceAll("{moves}", mode.moves));
  } else {
    showToast(memoryGame.hint || "Hint", memoryGame.hintText || "Pay attention to the icons.", memoryGame.hintEmphasis, memoryGame.hintUnderline);
  }
}

function handleHint() {
  if (impostorRound) {
    showImpostorTutorial();
    return;
  }
  if (introRunning || previewPhase || !tipsEnabled) return;
  // The first flip starts play before either the move count or timer ticks.
  const canReplayTutorial = !gameCompleted && !firstCard &&
    moves === 0 && matches === 0 && elapsedSeconds === 0;
  hintPressCount = canReplayTutorial ? hintPressCount + 1 : 0;
  if (hintPressCount === 3) {
    if (gameModes[gameMode].previewSeconds) { newGame(); showMemoryFlashTutorial(); }
    else runIntroTutorial();
    if (!isEmbedded) window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    return;
  }
  showModeHelp();
}

function startGame() {
  if (gameMode === "impostor") {
    if (newGame() === false) return;
    let seen = false;
    try { seen = Boolean(window.localStorage.getItem(impostorIntroStorageKey)); } catch {}
    if (!seen) showImpostorTutorial();
    return;
  }
  if (gameModes[gameMode].previewSeconds) { newGame(); return; }
  let needsCrazyIntro = false;
  let needsChallengeIntro = false;
  try { needsCrazyIntro = gameMode === "crazyMirrors" && !window.localStorage.getItem(crazyIntroStorageKey); } catch {}
  try { needsChallengeIntro = Boolean(challengeIntroStorageKeys[gameMode]) && !window.localStorage.getItem(challengeIntroStorageKeys[gameMode]); } catch {}
  if (hasSeenIntro() && !needsCrazyIntro && !needsChallengeIntro) {
    newGame();
    return;
  }

  runIntroTutorial();
}

function openLegendsPanel() {
  if (!gameCompleted) {
    return;
  }

  legendsPanel?.classList.add("is-visible");

  syncModalScrollLock();
}

function captureShareResult(outcome, reason = "") {
  shareResult = { outcome, reason, mode: gameMode, hard: hardModeEnabled,
    pairs: getPairCount(), matches, moves, seconds: elapsedSeconds,
    moveLimit: gameModes[gameMode].moves, tracksTime: gameModes[gameMode].tracksTime !== false };
}

function getResultShareText(outcome) { return sharing.getResultShareText(outcome); }
function shareGame(button = shareButton, outcome = null) { return sharing.shareGame(button, outcome); }

newGameButton.addEventListener("click", restartGame);
languageButton.addEventListener("click", (event) => {
  event.stopPropagation();
  toggleLanguageMenu();
});
languageMenu.addEventListener("click", (event) => {
  event.stopPropagation();
});
for (const mode of supportedThemes) {
  document.getElementById(`theme-${mode}`).addEventListener("change", event => {
    if (event.target.checked) setTheme(mode);
  });
}
document.addEventListener("click", (event) => {
  backgroundMusic.prepare();
  if (!languageControl.contains(event.target)) {
    closeLanguageMenu();
  }

  if (event.target.closest?.("#legendsRarityNote")) {
    event.preventDefault();
    openRarityPanel();
  }
});
document.addEventListener("keydown", (event) => {
  if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) keyboardNavigation = true;
  backgroundMusic.prepare();
  const activeModal = modalLayers.active();
  if (event.key === "Tab" && activeModal) {
    const panel = activeModal.panel;
    const controls = [...panel.querySelectorAll('button:not(:disabled), input:not(:disabled), a[href], iframe, .dialog-body[tabindex="0"]')]
      .filter((element) => !element.hidden && element.getAttribute("tabindex") !== "-1" && element.getClientRects().length && (element.type !== "radio" || element.checked));
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
      event.preventDefault();
      first?.focus();
    }
  }
  if (event.key === "Escape") {
    if (!restartPanel.classList.contains("is-visible") && settingsPanel.classList.contains("is-visible") && !languageMenu.hidden) {
      closeLanguageMenu();
      languageButton.focus();
      return;
    }
    closeLanguageMenu();
    modalLayers.closeActive();
  }
});
window.addEventListener("storage", (event) => {
  if (event.key === impostorTrialStorageKey) renderHomeScreen();
  if (event.key === resetStorageKey || (event.key === null && event.storageArea === window.localStorage)) {
    reloadAfterDataReset();
    return;
  }
  if (event.key === achievementsStorageKey) {
    achievements = readAchievements();
    updateAchievementsVisibility();
    renderHomeScreen();
    queueModeUnlocks();
    showNextAchievement();
    if (achievementsPanel.classList.contains("is-visible")) renderChallengeStats();
  }
  if (event.key === challengeStatsStorageKey) {
    updateAchievementsVisibility();
    if (achievementsPanel.classList.contains("is-visible")) renderChallengeStats();
  }
  if ([recordsStorageKey, "timelessMemoryCrazyMirrorsRecords:v1"].includes(event.key) && achievementsPanel.classList.contains("is-visible")) {
    renderPersonalRecords();
  }
  if (event.key === matchToastsStorageKey) {
    matchToastsEnabled = readMatchToastsEnabled();
    applyMatchToastsPreference();
  }
  if (event.key === shortNamesStorageKey) {
    shortNamesEnabled = readShortNamesEnabled();
    applyShortNamesPreference();
  }
  if (event.key === themeStorageKey) {
    searchParams.delete("theme");
    applyTheme();
    updatePreferenceUrl("theme", getStoredTheme());
  }
  if (event.key === soundStorageKey) {
    soundEnabled = readSoundEnabled();
    soundToggle.checked = soundEnabled;
    if (!soundEnabled) stopGameSounds();
  }
  if (event.key === spokenCountdownStorageKey) {
    spokenCountdownEnabled = readSpokenCountdownEnabled();
    spokenCountdownToggle.checked = spokenCountdownEnabled;
    if (!spokenCountdownEnabled) spokenCountdown.stop();
  }
  if (event.key === musicStorageKey) {
    musicEnabled = readMusicEnabled();
    musicToggle.checked = musicEnabled;
    backgroundMusic.sync();
  }
  if (event.key === tipsStorageKey) {
    tipsEnabled = readTipsEnabled();
    tipsToggle.checked = tipsEnabled;
    if (!tipsEnabled && legendToast.dataset.install === "true") hideLegendToast();
    hintPressCount = 0;
    setElementHidden(hintButton, gameCompleted || !tipsEnabled);
  }
});
window.addEventListener("beforeunload", warnBeforeLeaving);
// Android may resume the existing page after an external link, or restore it
// from the back/forward cache. Derive the lock from the visible dialogs without
// creating or traversing history entries during those lifecycle events.
function resumeGamePage() {
  if (previewPhase === "study") previewCountdown.resume();
  else if (previewPhase === "hiding" && previewFlipTimer === null) releaseMemoryPreview();
  refreshGameTime();
  refreshModalScrollLock();
  backgroundMusic.sync();
}
window.addEventListener("pageshow", resumeGamePage);
window.addEventListener("focus", resumeGamePage);
document.addEventListener("visibilitychange", () => {
  refreshGameTime();
  backgroundMusic.sync();
  if (document.visibilityState === "visible") refreshModalScrollLock();
  else stopGameSounds();
});
shareButton.addEventListener("click", () => {
  shareGame(shareButton).catch(() => {});
});
hintButton.addEventListener("click", handleHint);
winShareButton.addEventListener("click", () => {
  shareGame(winShareButton, "win").catch(() => {});
});
document.getElementById("gameOverShareButton").addEventListener("click", () => {
  shareGame(document.getElementById("gameOverShareButton"), "loss").catch(() => {});
});
function closeWinPanel() {
  winPanel.classList.remove("is-visible");
  syncModalScrollLock();
  focusNavigationControl(newGameButton);
}
closeWinButton.addEventListener("click", closeWinPanel);
viewLegendsButton?.addEventListener("click", openLegendsPanel);
topViewLegendsButton?.addEventListener("click", openLegendsPanel);
closeLegendsButton?.addEventListener("click", closeLegendsPanel);
closeAboutButton.addEventListener("click", closeAboutPanel);
cancelRestartButton.addEventListener("click", closeRestartPanel);
document.getElementById("confirmRestartButton").addEventListener("click", confirmRestartAction);
restartPanel.addEventListener("click", event => {
  if (event.target === restartPanel) closeRestartPanel();
});
aboutPanel.addEventListener("click", event => {
  if (event.target === aboutPanel) closeAboutPanel();
});
collectionButton.addEventListener("click", openCollection);
settingsButton.addEventListener("click", openSettings);
function closeGameOver() {
  gameOverPanel.classList.remove("is-visible");
  syncModalScrollLock();
  newGameButton.focus({ preventScroll: true });
}
document.getElementById("closeGameOverButton").addEventListener("click", closeGameOver);
document.getElementById("tryAgainButton").addEventListener("click", restartGame);
document.getElementById("gameOverRecordsButton").addEventListener("click", openAchievements);
gameOverPanel.addEventListener("click", event => { if (event.target === gameOverPanel) closeGameOver(); });
document.getElementById("resetGameButton").addEventListener("click", openDataResetConfirmation);
closeSettingsButton.addEventListener("click", closeSettings);
settingsPanel.addEventListener("click", event => {
  if (event.target === settingsPanel) closeSettings();
});
soundToggle.addEventListener("change", () => setSoundEnabled(soundToggle.checked));
spokenCountdownToggle.addEventListener("change", () => setSpokenCountdownEnabled(spokenCountdownToggle.checked));
musicToggle.addEventListener("change", () => setMusicEnabled(musicToggle.checked));
document.addEventListener("contextmenu", event => event.preventDefault(), { capture: true });

document.addEventListener("pointerdown", (event) => {
  keyboardNavigation = false;
  if (event?.pointerType === "mouse") backgroundMusic.prepare();
}, { passive: true, capture: true });
// Touch and pen activate media on release, even when a control consumes the click.
document.addEventListener("pointerup", (event) => {
  if (event.pointerType !== "mouse") backgroundMusic.prepare();
}, { passive: true, capture: true });
window.addEventListener("pagehide", () => {
  hideComboToast();
  spokenCountdown.stop();
  backgroundMusic.pause();
  previewCountdown.pause();
  window.clearTimeout(previewFlipTimer);
  previewFlipTimer = null;
});
matchToastsToggle.addEventListener("change", () => setMatchToastsEnabled(matchToastsToggle.checked));
tipsToggle.addEventListener("change", () => setTipsEnabled(tipsToggle.checked));
shortNamesToggle.addEventListener("change", () => setShortNamesEnabled(shortNamesToggle.checked));
hardModeToggle.addEventListener("change", () => {
  const enabled = hardModeToggle.checked;
  setHardModeEnabled(enabled);
  if (enabled && readAchievement("master")) window.location.reload();
});
achievementsButton.addEventListener("click", openAchievements);
progressView.bind();
winRecordsButton.addEventListener("click", openAchievements);
closeAchievementsButton.addEventListener("click", closeAchievements);
closeAchievementButton.addEventListener("click", closeAchievement);
achievementsPanel.addEventListener("click", event => {
  if (event.target === achievementsPanel) closeAchievements();
});
achievementPanel.addEventListener("click", event => {
  if (event.target === achievementPanel) closeAchievement();
});
document.getElementById("collectionSubmit").addEventListener("click", openContribution);
closeContributionButton.addEventListener("click", closeContribution);
contributionPanel.addEventListener("click", event => {
  if (event.target === contributionPanel) closeContribution();
});
closeCollectionButton.addEventListener("click", closeCollection);
collectionPanel.addEventListener("click", (event) => {
  if (event.target === collectionPanel) closeCollection();
});
closeRarityButton?.addEventListener("click", closeRarityPanel);
rarityPanel?.addEventListener("click", (event) => {
  if (event.target === rarityPanel) {
    closeRarityPanel();
  }
});
legendToastClose.addEventListener("click", () => {
  if (!introRunning) hideLegendToast();
});
legendToast.addEventListener("click", event => {
  if (legendToast.dataset.install === "true" && !legendToastClose.contains(event.target)) showIosInstallToast(true);
});
legendToastContent.addEventListener("keydown", event => {
  if (legendToast.dataset.install === "true" && ["Enter", " "].includes(event.key)) {
    event.preventDefault();
    showIosInstallToast(true);
  }
});
impostorControlsAboveMedia?.addEventListener("change", positionImpostorPanel);
window.addEventListener("resize", updateGameTitleVisibility);
window.addEventListener("resize", updateImpostorActionSpace);
window.visualViewport?.addEventListener("resize", updateGameTitleVisibility);
window.visualViewport?.addEventListener("resize", updateImpostorActionSpace);
if (window.requestAnimationFrame) {
  watchFoldableViewport(window, document, applyFoldableViewport);
  window.addEventListener("scroll", updateFoldableMatchToast, { passive: true });
  gameShell.addEventListener("scroll", updateFoldableMatchToast, { passive: true });
}
playAgainButton.addEventListener("click", restartGame);
applyTheme();
document.documentElement.dataset.embed = String(isEmbedded);
window.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener("change", () => applyTheme());
loadTranslations().then(() => {
  applyUiCopy();
  if (window.timelessMemoryStartup) window.timelessMemoryStartup.ready();
  else {
    // The game can still start if the optional loading UI script failed.
    document.getElementById("gameStartup").hidden = true;
    const shell = document.querySelector(".game-shell");
    shell.hidden = false;
    shell.inert = false;
    shell.setAttribute("aria-busy", "false");
  }
  evaluateAchievements();
  if (!isModeUnlocked(gameMode)) gameMode = "classic";
  if (isEmbedded) {
    homeScreen.hide();
    startGame();
  } else if (Object.hasOwn(gameModes, requestedMode) && isModeUnlocked(requestedMode)) {
    // Keep a home entry beneath direct mode launches for safe in-app Back.
    syncModalHistory();
    applyGameMode(requestedMode);
  } else showHome();
  showIosInstallToast();

  // focus-existing keeps normal app launches from resetting a round. Shortcut
  // launches must still navigate to their target; beforeunload protects an
  // unfinished round when the browser supports the confirmation prompt.
  window.launchQueue?.setConsumer(({ targetURL }) => {
    if (!targetURL) return;
    const target = new URL(targetURL);
    const current = new URL(window.location.href);
    const targetMode = target.searchParams.get("mode") === "ultimate" ? "memoryFlash" : target.searchParams.get("mode");
    if (target.origin !== current.origin || target.pathname !== current.pathname
      || !Object.hasOwn(gameModes, targetMode)) return;
    if (current.searchParams.has("version") && !target.searchParams.has("version")) {
      target.searchParams.set("version", current.searchParams.get("version"));
    }
    if (target.href !== current.href) window.location.assign(target.href);
  });
}).catch(error => {
  window.timelessMemoryStartup?.fail();
  console.error("Unable to initialize the memory game:", error);
});

initializeAnalytics({ window, document });
