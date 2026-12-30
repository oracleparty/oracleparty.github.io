// ============================================
// Oracle Party — Supabase Client (Re-export Hub)
// All domain modules re-exported for backward compatibility.
// ============================================

export { serverFunctionsMissing } from './db/client.js';
export { supabase } from './db/client.js';

// --- Rooms ---
export {
  generateRoomCode, createRoom, chaosAvailable, findRoomByCode, fetchPublicRooms,
  cleanupOrphanedRooms, cleanupAbandonedRooms, deleteRoom, deleteRoomBeacon, endRoomAsAdmin, fetchRoom,
  leaveRoomOnServer, leaveRoomBeacon, sweepRoomsOnServer,
  updateRoomStatus, updateGameState, startClockOnServer, advancePhaseOnServer, setPhaseOnServer, revealFinalQuestionOnServer, preflightRevealFinalQuestion,
  saveQuestionIds, appendUsedQuestionIds,
  addRoomScores, fetchRoomScores,
  getServerTimeOffset, testConnection,
  subscribeToRoom, createPresenceChannel, createHonkChannel,
  createTypingChannel, createDifficultyVoteChannel, unsubscribe,
} from './db/rooms.js';

// --- Players & Answers ---
export {
  addPlayer, claimSeat, addBot, isBannedFromRoom, promoteToHost, demoteHost, promoteToCohost, demoteCohost,
  removePlayer, kickPlayer, removePlayerBeacon, markDisconnectedBeacon, playerHeartbeat,
  fetchPlayers, toggleReady, draftAvailable, setDraftMove,
  subscribeToPlayers, insertGamePlay, incrementQuestionsAnswered, completeGamePlay,
  submitAnswer, fetchAnswersForQuestion, updateAnswerJudgment,
  fetchAllAnswers, insertBlankAnswers, insertAnswersIfAbsent, upsertAnswers, botAnswerOnServer,
  submitAnswerViaServer, fillBlankAnswersViaServer, saveDraftOnServer,
  setJudgementOnServer, disqualifyRoundOnServer, undisqualifyRoundOnServer,
  deleteAnswersByRoom, reassignPlayerAnswers, subscribeToAnswers,
  clapAnswerOnServer, fetchClaps, recordClapsOnServer, subscribeToClaps,
} from './db/players.js';

// --- Questions ---
export {
  fetchCategories, fetchQuestionCount, fetchQuestionsByCategory,
  fetchAllOpenQuestions, fetchExclusiveWildCardQuestions, fetchQuestionsForSubjects,
  fetchAllOpenQuestionCount, fetchExclusiveWildCardCount,
  fetchQuestionHistoryForUsers, fetchQuestionByDifficulty, fetchQuestionsByIds,
  upsertQuestionHistory, recordRoundHistory, amendQuestionHistory, revokeQuestionHistory,
  fetchMasteryCounts,
  upsertQuestionFeedback, deleteQuestionFeedbackByVoter, fetchQuestionFeedback,
  archiveQuestionFlags, fetchFlagArchive,
  fetchCategoryPlayCounts, recordQuestionOutcome, recordAnswerText, fetchAnswerTally,
  fetchQuestionPlayStats, fetchTopicSizes,
} from './db/questions.js';

// --- Chat ---
export {
  sendMessage, toggleMessageHeart, archiveChatMessages, fetchMessages,
  subscribeToMessages,
} from './db/chat.js';

// --- Social (profiles, friends, leaderboards, titles, settings) ---
export {
  generateDiscriminator, createProfile, fetchProfile, fetchProfileByTag,
  updateProfile, deleteMyAccount, fetchPlayerStats, fetchPlayerStatsBatch,
  fetchGameHistory, insertGameHistoryEntry, searchProfiles,
  fetchTitleUnlocks, upsertTitleUnlock,
  fetchAllPlayerStatsForLeaderboard, fetchPlayerTotalsForLeaderboard, fetchCategoryLeaderboard,
  fetchLeaderboard,
  rateHost, fetchHostReputations, describeHostReputation, hostRatingsAvailable,
  fetchGameHistorySince, fetchProfilesBatch,
  fetchSiteSettings, upsertSiteSetting, deleteSiteSetting,
  sendFriendRequest, fetchPendingRequests, fetchSentRequests,
  acceptFriendRequest, declineFriendRequest, cancelFriendRequest,
  createFriendship, removeFriend, fetchFriends, isFriend, hasFriends,
  subscribeToFriendRequests,
  fetchAdminAccountDetails, fetchAccountGames, fetchAccountPlayCounts,
  fetchTitleWords, saveTitleWord, deleteTitleWord,
  fetchBotProficiency,
  fetchClapHistory,
} from './db/social.js';
