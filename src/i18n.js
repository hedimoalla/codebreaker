/**
 * i18n.js — Internationalization (EN/FR) and theme (light/dark) management
 */
(function () {
  'use strict';

  const translations = {
    en: {
      // Page title and subtitle
      pageTitle: 'CodeBreaker - Word Puzzle Game',
      title: 'CodeBreaker',
      subtitle: 'Crack the number sequence to reveal the hidden word',

      // Top bar
      shardsPillTitle: 'Shards — earn by solving, spend on hints',
      rulesBtn: 'How to Play',
      audioToggleBtn: 'Toggle sound',
      alphabetToggleBtn: 'Show/hide letter chart (A=1 … Z=26)',
      playDaily: 'Play Daily',
      dailyWord: "Today's word",
      dailyComplete: '🎯 Daily Challenge Complete!',
      dailyMissed: 'Daily Challenge Over',
      dailyTime: 'Time',
      dailyStreak: 'Current Streak',
      dailyOffline: "Couldn't reach the server. Check your connection and try again.",
      dailyComeBack: 'Come back tomorrow for a new word!',
      backToMenu: 'Back to Menu',
      home: 'Home',
      achievementsBtn: 'Achievements',
      storeBtn: 'Store',
      settingsBtn: 'Settings',

      // Game stats
      round: 'Round',
      correct: 'Correct',
      attempts: 'Attempts',
      streak: 'Streak',

      // Game challenge
      decodeSequence: 'Decode this scrambled number sequence:',
      loading: 'Loading',

      // Hints
      hints: 'Hints:',
      wordLength: 'Word length: ? letters',
      difficulty: 'Difficulty: —',

      // Scribble area
      scribbleHeader: '✏️ Scribble Area - Draft your solution',
      clearCanvas: 'Clear',
      scribblePlaceholder: 'Type your notes here, e.g. 3 1 11 5 = C A K E',

      // Ambiguity warning
      ambiguityShort: 'Multiple readings possible',
      placed: 'Placed',
      digitsConflict: 'These letters don\'t fit the digits',
      ambiguityWarning: '⚠️ Multiple interpretations possible! Here\'s how the digits could be parsed:',

      // Input
      enterGuess: 'Enter your guess (one letter per box):',

      // Controls
      submitGuess: 'Submit Guess',
      nextWord: 'Next Word ➜',
      hint: 'Hint',
      newGame: 'New Game',
      clear: 'Clear',

      // Result
      makeGuess: 'Make your guess to see the result!',
      checking: 'Checking your guess',

      // Sidebar
      thisSession: 'This Session',
      bestRound: 'Best round',
      totalCorrect: 'Total correct',
      achievements: 'Achievements',
      referenceGuide: 'Reference Guide:',

      // How to Play modal
      howToPlay: 'How to Play',
      rule1Title: '1. The cipher.',
      rule1Text: 'Every letter has a number: A=1, B=2, ... Z=26 (tap 🔤 at the top to show or hide the Reference Guide chart).',
      rule2Title: '2. The challenge.',
      rule2Text: 'The secret word gets converted to numbers, those numbers are shuffled into a random order, and then joined into one long digit string with no separators. That\'s what you see in the box at the top. Your job: figure out which digits belong together, and unscramble them into a real word.',
      rule3Title: '3. The red cumulative-sum boxes — read this one carefully.',
      rule3Text: 'The small red numbers under some letter boxes are not a single letter\'s value. They\'re a running total of the answer\'s letter-values, added up left to right. That\'s why they climb well past 26 — they\'re a sum of several letters, not one. Use them to check whether you\'ve split the digits correctly so far. Example, for the word CAKE (C=3, A=1, K=11, E=5):',
      rule3Example: '3, then 3+1=4, then 4+11=15, then 15+5=20 — each box shows the total so far, not just that one letter.',
      rule4Title: '4. Multiple interpretations.',
      rule4Text: 'Sometimes the scrambled digits can also be split into a completely different real word by coincidence. When that happens, you\'ll see a warning listing the alternate reading(s) — just for awareness, it doesn\'t change your target.',
      rule5Title: '5. Scribble area.',
      rule5Text: 'A text box to type out your working, like how you split the digits and which letters they give. It\'s purely for your own notes: it stays put after a wrong guess and clears when you move on to the next word.',
      rule6Title: '6. Hints.',
      rule6Text: 'Spend Shards to instantly reveal one letter. Shards are earned by solving puzzles — more for solving on your first try, and a bonus if the round had a multiple-interpretation warning.',
      rule7Title: '7. Difficulty.',
      rule7Text: 'Word length increases as your round number climbs, and fewer cumulative-sum checkpoints are shown at higher difficulty. Medium unlocks after you solve 4 words on Easy, and Hard after 3 words on Medium. They don\'t need to be in a row.',
      levelLocked: 'Solve {n} {level} words to unlock · {done}/{n}',
      levelLockedToast: '🔒 {target} is locked. Solve {left} more on {level}.',
      levelProgressHint: '{target} {done}/{n}',
      levelUnlocked: '🔓 {level} unlocked! Choose it on the home screen.',

      // Store modal
      store: 'Store',
      comingSoon: 'Coming soon',
      owned: 'Owned',
      item_archive_name: 'Daily Word Archive',
      item_archive_desc: 'Every past daily puzzle. One-time {price}.',

      // Account and purchase
      account: 'Account',
      signIn: 'Sign in',
      signOut: 'Sign out',
      signInIntro: 'Sign in so your purchase and progress follow you to your other devices.',
      orEmail: 'or get a link by email',
      googleFailed: 'Google sign-in didn’t finish. Try again.',
      emailLabel: 'Email address',
      sendLink: 'Email me a link',
      linkSent: 'We sent a link to {email}. Open it in this browser to continue.',
      linkSpam: 'Nothing after a few minutes? Check your spam folder.',
      otherEmail: 'Use another email',
      emailWait: 'Please wait a minute before asking for another link.',
      emailNotAllowed: 'We can’t send email to that address yet.',
      signInFailed: 'Could not send the link. Try again later.',
      linkInvalid: 'That sign-in link has expired or was already used. Ask for a new one.',
      signedInAs: 'Signed in as {email}',
      signedOut: 'Signed out',
      buyFor: 'Buy · {price}',
      archiveLocked: 'Replay every past daily word. One-time {price}.',
      haveBought: 'Already bought it? Sign in',
      alreadyOwned: 'You already own the archive.',
      buyOnWeb: 'Buying isn’t available here yet.',
      checkoutFailed: 'Checkout could not open. Check your connection.',
      paymentReceived: 'Payment received. Unlocking the archive…',
      archiveUnlocked: 'The archive is unlocked. Enjoy!',
      unlockSlow: 'Payment received. The archive should unlock within a few minutes.',
      buy: 'Buy',

      // Settings modal
      settings: 'Settings',
      soundEffects: 'Sound effects',
      inkTheme: 'Ink theme',
      defaultPurple: 'Default (Purple)',
      neonGreen: 'Neon Green',
      gold: 'Gold',
      enabled: 'Enabled',
      cloudSave: 'Cloud Save',
      appVersion: 'App version',
      resetProgress: 'Reset All Progress',
      archive: 'Daily Word Archive',
      archiveLoading: 'Loading the archive…',
      archiveEmpty: 'The archive is empty. Come back tomorrow.',
      archiveResume: 'Resume',
      deleteOnline: 'Delete my online data',
      deleteOnlineConfirm: 'Delete your ID, email address, daily challenge records, cloud save and purchase record from our server? If you bought the archive, you will lose access to it. Cloud save will be turned off. Progress on this device is kept. This cannot be undone.',
      deleteOnlineDone: 'Your online data has been deleted.',
      deleteOnlineNone: 'There is no online data linked to this device.',
      deleteOnlineFailed: "Couldn't delete your online data. Check your connection and try again.",
      privacyPolicy: 'Privacy Policy',
      credits: 'Credits',
      terms: 'Terms',
      refundPolicy: 'Refunds',
      pricing: 'Pricing',
      contact: 'Contact',
      language: 'Language',
      theme: 'Theme',
      light: 'Light',
      dark: 'Dark',

      // About modal
      about: 'About CodeBreaker',
      aboutText: 'CodeBreaker — crack scrambled A=1..Z=26 number ciphers to reveal hidden words.',
      version: 'Version',

      // Toast and notifications
      correctGuess: 'Correct!',
      incorrectGuess: 'Not quite. Try again!',
      notAWord: 'Not a valid word. Try again!',
      hintRevealed: 'Letter revealed!',
      newGameStarted: 'New game started!',
      progressReset: 'Progress reset!',
      gameWon: 'You solved it!',
      solveTime: 's',
      shardsEarned: 'Shards earned',
      wordWas: 'The word was:',
      attemptsLeft: '{n} attempts left.',
      oneAttemptLeft: '1 attempt left.',
      outOfAttempts: 'Out of attempts.',
      alreadyTried: 'You already tried that word.',

      // Menu
      selectLanguage: 'Select Language',
      selectDifficulty: 'Select Difficulty',
      dailyChallenge: 'Daily Challenge',
      tut1Title: 'Every letter is a number',
      tut1Text: 'A=1, B=2 … Z=26. Tap each letter to see its number.',
      tut2Title: 'The numbers get shuffled',
      tut2Text: "The word's numbers are shuffled, then glued into one string with no spaces. That string is your puzzle.",
      tut3Title: 'Split the digits back apart',
      tut3Text: 'Tap between two digits to join or cut them. Find a split where every piece is a letter from 1 to 26.',
      tut4Title: 'Use the running totals',
      tut4Text: 'Small badges show the total of the letters so far. Tap a tile to reveal its total. Stuck? Spend ◆ Shards on a hint. You get 3 attempts per puzzle; guesses that aren\'t words don\'t count.',
      tutShuffle: 'Shuffle',
      tutBack: 'Back',
      tutNext: 'Next',
      tutSkip: 'Skip',
      tutDone: "Let's play",
      tutReadsAs: 'This reads as',
      tutTryAgain: 'Not quite — the word has 4 letters. Try another split.',
      tutSplitWin: 'Nice! K, C, A, E — now rearrange them into a word: CAKE.',
      tutTotalsNote: 'Running total after each letter: 3, then +1 = 4, then +11 = 15, then +5 = 20.',
      tutTotalsTap: 'Tap a tile to reveal its total.',
      skipToPuzzle: 'Skip to puzzle',
      haptics: 'Vibration',
      letterOf: 'Letter {n} of {total}',
      runningTotal: 'running total {sum}',
      homeTagline: 'Crack number sequences to reveal hidden words',
      dailySub: 'One new 5-letter word every day',
      nextWordIn: 'New word in',
      easy: 'Easy',
      easyDesc: 'Short words, gentle progression',
      medium: 'Medium',
      mediumDesc: 'Balanced challenge',
      hard: 'Hard',
      hardDesc: 'Long words, fast progression',
      play: 'Play',
      rulesTitle: 'How to Play',
      rule1: '1. The cipher:',
      rule1Desc: 'Every letter has a number: A=1, B=2, ... Z=26',
      rule2: '2. The challenge:',
      rule2Desc: 'Unscramble the shuffled digits into a real word.',
      rule3: '3. Red cumulative-sum boxes:',
      rule3Desc: 'Running totals of letter-values added left to right. Use them to verify your splits.',
      rule4: '4. Multiple interpretations:',
      rule4Desc: 'Sometimes digits can form different words. You will see warnings.',
      rule5: '5. Scribble area:',
      rule5Desc: 'Scratch space for your notes.',
      rule6: '6. Hints:',
      rule6Desc: 'Spend Shards to reveal letters. Shards earned by solving puzzles.',
      rule7: '7. Difficulty:',
      rule7Desc: 'Words get longer and checkpoints fewer as you progress.',

      // Footer
      footerVersion: 'v1.0.0',

      close: 'Close',
      loadingWords: 'Loading word database',
      loadingDaily: 'Loading Daily Challenge',
      loadFailed: 'Failed to load: {error}',
      fillAllBoxes: 'Please fill in all letter boxes!',
      lettersOnly: 'Please enter only letters!',
      hintTooExpensive: 'Not enough shards — hints cost {cost}◆',
      noEmptyBoxes: 'No empty boxes left to hint',
      sumTitleOne: 'Value of the first letter',
      sumTitle: 'Sum of the first {n} letters\' values',
      achievementUnlocked: 'Achievement unlocked: {name}',
      resetConfirm: 'Reset ALL progress? This clears shards, achievements, and stats. This cannot be undone.',
      cloudEnabled: 'Cloud save enabled!',
      cloudFailed: 'Cloud save failed. Try again later.',
      ach_first_blood_name: 'First Crack',
      ach_first_blood_desc: 'Solve your first code.',
      ach_ten_correct_name: 'Code Adept',
      ach_ten_correct_desc: 'Solve 10 codes.',
      ach_fifty_correct_name: 'Code Veteran',
      ach_fifty_correct_desc: 'Solve 50 codes.',
      ach_century_name: 'Century Breaker',
      ach_century_desc: 'Solve 100 codes.',
      ach_streak_5_name: 'On a Roll',
      ach_streak_5_desc: '5 correct in a row.',
      ach_streak_10_name: 'Unstoppable',
      ach_streak_10_desc: '10 correct in a row.',
      ach_quick_thinker_name: 'Quick Thinker',
      ach_quick_thinker_desc: 'Solve a code in under 10 seconds.',
      ach_ambiguity_master_name: 'Ambiguity Master',
      ach_ambiguity_master_desc: 'Solve a code that had multiple valid interpretations.',
      ach_grandmaster_name: 'Grandmaster',
      ach_grandmaster_desc: 'Reach round 16 (11-letter words).',
    },
    fr: {
      // Page title and subtitle
      pageTitle: 'CodeBreaker - Jeu de puzzle de mots',
      title: 'CodeBreaker',
      subtitle: 'Décodez la séquence de nombres pour révéler le mot caché',

      // Top bar
      shardsPillTitle: 'Fragments — gagnez en résolvant, dépensez pour des indices',
      rulesBtn: 'Comment jouer',
      audioToggleBtn: 'Activer/couper le son',
      alphabetToggleBtn: 'Afficher/masquer le tableau des lettres (A=1 … Z=26)',
      playDaily: 'Jouer au défi du jour',
      dailyWord: 'Mot du jour',
      dailyComplete: '🎯 Défi du jour réussi !',
      dailyMissed: 'Défi du jour terminé',
      dailyTime: 'Temps',
      dailyStreak: 'Série actuelle',
      dailyOffline: "Serveur injoignable. Vérifiez votre connexion et réessayez.",
      dailyComeBack: 'Revenez demain pour un nouveau mot !',
      backToMenu: 'Retour au menu',
      home: 'Accueil',
      achievementsBtn: 'Réalisations',
      storeBtn: 'Boutique',
      settingsBtn: 'Paramètres',

      // Game stats
      round: 'Manche',
      correct: 'Réussis',
      attempts: 'Tentatives',
      streak: 'Série',

      // Game challenge
      decodeSequence: 'Décodez cette séquence de nombres mélangés :',
      loading: 'Chargement',

      // Hints
      hints: 'Indices :',
      wordLength: 'Longueur du mot : ? lettres',
      difficulty: 'Difficulté : —',

      // Scribble area
      scribbleHeader: '✏️ Zone de brouillon - Préparez votre solution',
      clearCanvas: 'Effacer',
      scribblePlaceholder: 'Tapez vos notes ici, ex. 3 1 11 5 = C A K E',

      // Ambiguity warning
      ambiguityShort: 'Plusieurs lectures possibles',
      placed: 'Placées',
      digitsConflict: 'Ces lettres ne correspondent pas aux chiffres',
      ambiguityWarning: '⚠️ Plusieurs interprétations possibles! Voici comment les chiffres pourraient être analysés:',

      // Input
      enterGuess: 'Entrez votre réponse (une lettre par case) :',

      // Controls
      submitGuess: 'Soumettre',
      nextWord: 'Mot suivant ➜',
      hint: 'Indice',
      newGame: 'Nouvelle partie',
      clear: 'Effacer',

      // Result
      makeGuess: 'Proposez un mot pour voir le résultat !',
      checking: 'Vérification de votre réponse',

      // Sidebar
      thisSession: 'Cette session',
      bestRound: 'Meilleure manche',
      totalCorrect: 'Total réussis',
      achievements: 'Réalisations',
      referenceGuide: 'Guide de référence :',

      // How to Play modal
      howToPlay: 'Comment jouer',
      rule1Title: '1. Le chiffre.',
      rule1Text: 'Chaque lettre a un numéro: A=1, B=2, ... Z=26 (touchez 🔤 en haut pour afficher ou masquer le guide de référence).',
      rule2Title: '2. Le défi.',
      rule2Text: 'Le mot secret est converti en nombres, ces nombres sont mélangés dans un ordre aléatoire, puis joints en une longue chaîne de chiffres sans séparateurs. C\'est ce que vous voyez dans la case en haut. Votre travail: comprendre quels chiffres vont ensemble et les brouiller dans un vrai mot.',
      rule3Title: '3. Les cases rouges de somme cumulative — lisez attentivement.',
      rule3Text: 'Les petits chiffres rouges sous certaines cases de lettres ne sont pas la valeur d\'une seule lettre. C\'est un total cumulatif des valeurs des lettres de la réponse, ajoutées de gauche à droite. C\'est pourquoi ils montent bien au-delà de 26 — c\'est la somme de plusieurs lettres, pas une. Utilisez-les pour vérifier si vous avez bien divisé les chiffres jusqu\'à présent. Par exemple, pour le mot CAKE (C=3, A=1, K=11, E=5):',
      rule3Example: '3, puis 3+1=4, puis 4+11=15, puis 15+5=20 — chaque case montre le total jusqu\'à présent, pas juste cette lettre.',
      rule4Title: '4. Interprétations multiples.',
      rule4Text: 'Parfois, les chiffres brouillés peuvent également être divisés en un mot réel complètement différent par coïncidence. Quand cela se produit, vous verrez un avertissement répertoriant les lectures alternatives — juste pour votre connaissance, cela ne change pas votre cible.',
      rule5Title: '5. Zone de brouillon.',
      rule5Text: 'Une zone de texte pour taper votre raisonnement, par exemple comment vous découpez les chiffres et les lettres obtenues. C\'est uniquement pour vos propres notes : elle reste en place après une mauvaise réponse et s\'efface quand vous passez au mot suivant.',
      rule6Title: '6. Indices.',
      rule6Text: 'Dépensez des fragments pour révéler instantanément une lettre. Les fragments sont gagnés en résolvant des énigmes — plus pour résoudre au premier essai, et un bonus si la manche avait un avertissement d\'interprétations multiples.',
      rule7Title: '7. Difficulté.',
      rule7Text: 'La longueur du mot augmente à mesure que votre numéro de manche augmente, et moins de points de contrôle de somme cumulative sont affichés à une difficulté plus élevée. Le niveau Moyen se débloque après 4 mots trouvés en Facile, et le niveau Difficile après 3 mots trouvés en Moyen. Ils n’ont pas besoin d’être consécutifs.',
      levelLocked: 'Trouvez {n} mots en {level} pour débloquer · {done}/{n}',
      levelLockedToast: '🔒 Niveau {target} verrouillé. Encore {left} à trouver en {level}.',
      levelProgressHint: '{target} {done}/{n}',
      levelUnlocked: '🔓 Niveau {level} débloqué ! Choisissez-le sur l’écran d’accueil.',

      // Store modal
      store: 'Boutique',
      comingSoon: 'Bientôt',
      owned: 'Achetée',
      item_archive_name: 'Archive des mots du jour',
      item_archive_desc: 'Tous les défis quotidiens passés. {price} en une fois.',

      // Account and purchase
      account: 'Compte',
      signIn: 'Se connecter',
      signOut: 'Se déconnecter',
      signInIntro: 'Connectez-vous pour retrouver votre achat et votre progression sur vos autres appareils.',
      orEmail: 'ou recevez un lien par e-mail',
      googleFailed: 'La connexion avec Google n’a pas abouti. Réessayez.',
      emailLabel: 'Adresse e-mail',
      sendLink: 'Recevoir un lien',
      linkSent: 'Nous avons envoyé un lien à {email}. Ouvrez-le dans ce navigateur pour continuer.',
      linkSpam: 'Rien après quelques minutes ? Vérifiez vos courriers indésirables.',
      otherEmail: 'Utiliser une autre adresse',
      emailWait: 'Patientez une minute avant de demander un autre lien.',
      emailNotAllowed: 'Nous ne pouvons pas encore envoyer d’e-mail à cette adresse.',
      signInFailed: 'Impossible d’envoyer le lien. Réessayez plus tard.',
      linkInvalid: 'Ce lien de connexion a expiré ou a déjà servi. Demandez-en un nouveau.',
      signedInAs: 'Connecté : {email}',
      signedOut: 'Déconnecté',
      buyFor: 'Acheter · {price}',
      archiveLocked: 'Rejouez tous les mots du jour passés. {price} en une fois.',
      haveBought: 'Déjà acheté ? Connectez-vous',
      alreadyOwned: 'Vous avez déjà l’archive.',
      buyOnWeb: 'L’achat n’est pas encore disponible ici.',
      checkoutFailed: 'Impossible d’ouvrir le paiement. Vérifiez votre connexion.',
      paymentReceived: 'Paiement reçu. Déblocage de l’archive…',
      archiveUnlocked: 'L’archive est débloquée. Bon jeu !',
      unlockSlow: 'Paiement reçu. L’archive devrait se débloquer d’ici quelques minutes.',
      buy: 'Acheter',

      // Settings modal
      settings: 'Paramètres',
      soundEffects: 'Effets sonores',
      inkTheme: 'Thème d\'encre',
      defaultPurple: 'Par défaut (violet)',
      neonGreen: 'Vert néon',
      gold: 'Or',
      enabled: 'Activé',
      cloudSave: 'Sauvegarde cloud',
      appVersion: 'Version de l\'application',
      resetProgress: 'Réinitialiser la progression',
      archive: 'Archive des mots du jour',
      archiveLoading: 'Chargement de l’archive…',
      archiveEmpty: 'L’archive est vide. Revenez demain.',
      archiveResume: 'Reprendre',
      deleteOnline: 'Supprimer mes données en ligne',
      deleteOnlineConfirm: 'Supprimer de notre serveur votre identifiant, votre adresse e-mail, vos résultats du défi du jour, votre sauvegarde cloud et la trace de votre achat ? Si vous avez acheté l’archive, vous en perdrez l’accès. La sauvegarde cloud sera désactivée. La progression sur cet appareil est conservée. Cette action est irréversible.',
      deleteOnlineDone: 'Vos données en ligne ont été supprimées.',
      deleteOnlineNone: 'Aucune donnée en ligne n’est liée à cet appareil.',
      deleteOnlineFailed: 'Impossible de supprimer vos données en ligne. Vérifiez votre connexion et réessayez.',
      privacyPolicy: 'Politique de confidentialité',
      credits: 'Crédits',
      terms: 'Conditions',
      refundPolicy: 'Remboursements',
      pricing: 'Tarifs',
      contact: 'Contact',
      language: 'Langue',
      theme: 'Thème',
      light: 'Clair',
      dark: 'Sombre',

      // About modal
      about: 'À propos de CodeBreaker',
      aboutText: 'CodeBreaker — décode les chiffrements de nombres brouillés A=1..Z=26 pour révéler les mots cachés.',
      version: 'Version',

      // Toast and notifications
      correctGuess: 'Correct !',
      incorrectGuess: 'Pas tout à fait. Réessayez !',
      notAWord: 'Ce mot n’existe pas. Réessayez !',
      hintRevealed: 'Lettre révélée!',
      newGameStarted: 'Nouvelle partie commencée!',
      progressReset: 'Progression réinitialisée!',
      gameWon: 'Vous l\'avez résolu!',
      solveTime: 's',
      shardsEarned: 'Fragments gagnés',
      wordWas: 'Le mot était :',
      attemptsLeft: '{n} essais restants.',
      oneAttemptLeft: '1 essai restant.',
      outOfAttempts: 'Plus d’essais.',
      alreadyTried: 'Vous avez déjà essayé ce mot.',

      // Menu
      selectLanguage: 'Sélectionnez la langue',
      selectDifficulty: 'Sélectionnez la difficulté',
      dailyChallenge: 'Défi quotidien',
      tut1Title: 'Chaque lettre est un nombre',
      tut1Text: 'A=1, B=2 … Z=26. Touchez chaque lettre pour voir son nombre.',
      tut2Title: 'Les nombres sont mélangés',
      tut2Text: "Les nombres du mot sont mélangés puis collés en une seule chaîne sans espaces. Cette chaîne est votre énigme.",
      tut3Title: 'Séparez à nouveau les chiffres',
      tut3Text: 'Touchez entre deux chiffres pour les joindre ou les couper. Trouvez un découpage où chaque morceau est une lettre de 1 à 26.',
      tut4Title: 'Utilisez les totaux cumulés',
      tut4Text: "De petits badges indiquent le total des lettres jusque-là. Touchez une case pour voir son total. Bloqué ? Dépensez des ◆ fragments pour un indice. Vous avez 3 essais par énigme ; les mots inexistants ne comptent pas.",
      tutShuffle: 'Mélanger',
      tutBack: 'Retour',
      tutNext: 'Suivant',
      tutSkip: 'Passer',
      tutDone: 'Jouons',
      tutReadsAs: 'Cela se lit',
      tutTryAgain: 'Pas tout à fait — le mot a 4 lettres. Essayez un autre découpage.',
      tutSplitWin: 'Bravo ! K, C, A, E — réorganisez-les en un mot : CAKE.',
      tutTotalsNote: 'Total cumulé après chaque lettre : 3, puis +1 = 4, puis +11 = 15, puis +5 = 20.',
      tutTotalsTap: 'Touchez une case pour voir son total.',
      skipToPuzzle: "Aller à l'énigme",
      haptics: 'Vibrations',
      letterOf: 'Lettre {n} sur {total}',
      runningTotal: 'total cumulé {sum}',
      homeTagline: 'Déchiffrez les suites de nombres pour révéler les mots cachés',
      dailySub: 'Un nouveau mot de 5 lettres chaque jour',
      nextWordIn: 'Nouveau mot dans',
      easy: 'Facile',
      easyDesc: 'Mots courts, progression douce',
      medium: 'Moyen',
      mediumDesc: 'Défi équilibré',
      hard: 'Difficile',
      hardDesc: 'Mots longs, progression rapide',
      play: 'Jouer',
      rulesTitle: 'Comment jouer',
      rule1: '1. Le chiffre:',
      rule1Desc: 'Chaque lettre a un numéro: A=1, B=2, ... Z=26',
      rule2: '2. Le défi:',
      rule2Desc: 'Débrouiller les chiffres mélangés en un vrai mot.',
      rule3: '3. Cases rouges de somme cumulative:',
      rule3Desc: 'Totaux courants des valeurs de lettres additionnées de gauche à droite. Utilisez-les pour vérifier vos divisions.',
      rule4: '4. Interprétations multiples:',
      rule4Desc: 'Parfois, les chiffres peuvent former différents mots. Vous verrez des avertissements.',
      rule5: '5. Zone de brouillon:',
      rule5Desc: 'Espace de travail pour vos notes.',
      rule6: '6. Indices:',
      rule6Desc: 'Dépensez des fragments pour révéler des lettres. Les fragments sont gagnés en résolvant des énigmes.',
      rule7: '7. Difficulté:',
      rule7Desc: 'Les mots deviennent plus longs et les points de contrôle moins nombreux à mesure que vous progressez.',

      // Footer
      footerVersion: 'v1.0.0',

      close: 'Fermer',
      loadingWords: 'Chargement du dictionnaire',
      loadingDaily: 'Chargement du défi du jour',
      loadFailed: 'Échec du chargement : {error}',
      fillAllBoxes: 'Remplissez toutes les cases !',
      lettersOnly: 'Saisissez uniquement des lettres !',
      hintTooExpensive: 'Pas assez de fragments — un indice coûte {cost}◆',
      noEmptyBoxes: 'Plus aucune case vide à révéler',
      sumTitleOne: 'Valeur de la première lettre',
      sumTitle: 'Somme des valeurs des {n} premières lettres',
      achievementUnlocked: 'Réalisation débloquée : {name}',
      resetConfirm: 'Réinitialiser TOUTE la progression ? Les fragments, les réalisations et les statistiques seront effacés. Cette action est irréversible.',
      cloudEnabled: 'Sauvegarde cloud activée !',
      cloudFailed: 'Échec de la sauvegarde cloud. Réessayez plus tard.',
      ach_first_blood_name: 'Premier déchiffrage',
      ach_first_blood_desc: 'Résolvez votre premier code.',
      ach_ten_correct_name: 'Adepte du code',
      ach_ten_correct_desc: 'Résolvez 10 codes.',
      ach_fifty_correct_name: 'Vétéran du code',
      ach_fifty_correct_desc: 'Résolvez 50 codes.',
      ach_century_name: 'Centurion',
      ach_century_desc: 'Résolvez 100 codes.',
      ach_streak_5_name: 'Sur la lancée',
      ach_streak_5_desc: '5 bonnes réponses d’affilée.',
      ach_streak_10_name: 'Inarrêtable',
      ach_streak_10_desc: '10 bonnes réponses d’affilée.',
      ach_quick_thinker_name: 'Esprit vif',
      ach_quick_thinker_desc: 'Résolvez un code en moins de 10 secondes.',
      ach_ambiguity_master_name: 'As de l’ambiguïté',
      ach_ambiguity_master_desc: 'Résolvez un code qui avait plusieurs interprétations valables.',
      ach_grandmaster_name: 'Grand maître',
      ach_grandmaster_desc: 'Atteignez la manche 16 (mots de 11 lettres).',
    }
  };

  class I18n {
    constructor() {
      this.currentLanguage = localStorage.getItem('language') || 'en';
      this.currentTheme = localStorage.getItem('theme') || 'dark';
      this.applyTheme();
    }

    t(key, vars) {
      const text = translations[this.currentLanguage][key] || translations['en'][key] || key;
      return vars ? text.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? vars[name] : match)) : text;
    }

    setLanguage(lang) {
      if (translations[lang]) {
        this.currentLanguage = lang;
        localStorage.setItem('language', lang);
        return true;
      }
      return false;
    }

    getLanguage() {
      return this.currentLanguage;
    }

    setTheme(theme) {
      if (['light', 'dark'].includes(theme)) {
        this.currentTheme = theme;
        localStorage.setItem('theme', theme);
        this.applyTheme();
        return true;
      }
      return false;
    }

    getTheme() {
      return this.currentTheme;
    }

    applyTheme() {
      const root = document.documentElement;
      if (this.currentTheme === 'dark') {
        root.style.colorScheme = 'dark';
        root.classList.add('dark-mode');
        root.classList.remove('light-mode');
      } else {
        root.style.colorScheme = 'light';
        root.classList.add('light-mode');
        root.classList.remove('dark-mode');
      }
    }

    getAvailableLanguages() {
      return Object.keys(translations);
    }

    getAvailableThemes() {
      return ['light', 'dark'];
    }
  }

  window.I18n = new I18n();
})();
