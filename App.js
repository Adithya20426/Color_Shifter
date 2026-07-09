import React, { useState, useRef, useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View, TouchableOpacity, SafeAreaView, Animated, PanResponder, Modal } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Dimension constant for the player blocks
const BLOCK_SIZE = 54;

/**
 * Shuffles an array of colors using the Fisher-Yates algorithm
 * to ensure all 3 colors appear exactly once in a randomized order.
 */
const shuffleColors = () => {
  const colors = ['red', 'blue', 'green'];
  const shuffled = [...colors];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
};

/**
 * DraggableBlock Component
 * Represents a single color block that the user can drag horizontally and vertically.
 * Snaps to the nearest lane on release and swaps position with any occupying block.
 */
function DraggableBlock({ color, currentLane, laneWidth, onDragRelease }) {
  const [isDragging, setIsDragging] = useState(false);

  const animatedLeft = useRef(new Animated.Value(0)).current;
  const animatedTop = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(1)).current;

  const currentLeft = useRef(0);
  const currentTop = useRef(0);
  const dragStartLeft = useRef(0);
  const currentLaneRef = useRef(currentLane);
  const laneWidthRef = useRef(laneWidth);
  const onDragReleaseRef = useRef(onDragRelease);

  const targetLeft = currentLane * laneWidth + (laneWidth - BLOCK_SIZE) / 2;
  const targetLeftRef = useRef(targetLeft);
  const isInitial = useRef(true);

  useEffect(() => {
    const leftId = animatedLeft.addListener(({ value }) => {
      currentLeft.current = value;
    });
    const topId = animatedTop.addListener(({ value }) => {
      currentTop.current = value;
    });
    return () => {
      animatedLeft.removeListener(leftId);
      animatedTop.removeListener(topId);
    };
  }, [animatedLeft, animatedTop]);

  useEffect(() => {
    currentLaneRef.current = currentLane;
    laneWidthRef.current = laneWidth;
    onDragReleaseRef.current = onDragRelease;
    targetLeftRef.current = targetLeft;
  }, [currentLane, laneWidth, onDragRelease, targetLeft]);

  useEffect(() => {
    if (laneWidth === 0) return;

    if (isInitial.current) {
      animatedLeft.setValue(targetLeft);
      isInitial.current = false;
    } else if (!isDragging) {
      Animated.spring(animatedLeft, {
        toValue: targetLeft,
        useNativeDriver: false,
        tension: 45,
        friction: 8,
      }).start();
    }
  }, [targetLeft, laneWidth, isDragging]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      
      onPanResponderGrant: () => {
        setIsDragging(true);
        dragStartLeft.current = currentLeft.current;

        Animated.spring(scale, {
          toValue: 1.15,
          useNativeDriver: false,
          tension: 80,
          friction: 6,
        }).start();
      },

      onPanResponderMove: (evt, gestureState) => {
        animatedLeft.setValue(dragStartLeft.current + gestureState.dx);
        animatedTop.setValue(gestureState.dy);
      },

      onPanResponderRelease: (evt, gestureState) => {
        setIsDragging(false);

        Animated.spring(scale, {
          toValue: 1,
          useNativeDriver: false,
          tension: 60,
          friction: 7,
        }).start();

        Animated.spring(animatedTop, {
          toValue: 0,
          useNativeDriver: false,
          tension: 45,
          friction: 8,
        }).start();

        const releaseX = currentLeft.current + BLOCK_SIZE / 2;
        const targetLane = Math.max(0, Math.min(2, Math.floor(releaseX / laneWidthRef.current)));

        onDragReleaseRef.current(color, currentLaneRef.current, targetLane);
      },

      onPanResponderTerminate: () => {
        setIsDragging(false);
        Animated.parallel([
          Animated.spring(animatedLeft, {
            toValue: targetLeftRef.current,
            useNativeDriver: false,
          }),
          Animated.spring(animatedTop, {
            toValue: 0,
            useNativeDriver: false,
          }),
          Animated.spring(scale, {
            toValue: 1,
            useNativeDriver: false,
          }),
        ]).start();
      },
    })
  ).current;

  const blockStyles = {
    red: styles.redBlock,
    blue: styles.blueBlock,
    green: styles.greenBlock,
  };

  return (
    <Animated.View
      {...panResponder.panHandlers}
      style={[
        styles.playerBlock,
        blockStyles[color],
        {
          left: animatedLeft,
          transform: [{ scale: scale }, { translateY: animatedTop }],
          zIndex: isDragging ? 100 : 10,
        },
      ]}
    />
  );
}

export default function App() {
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [gameStarted, setGameStarted] = useState(false);
  const [highScore, setHighScore] = useState(0);

  // Player blocks configurations
  const [laneColors, setLaneColors] = useState(['red', 'blue', 'green']);
  const [boardDimensions, setBoardDimensions] = useState({ width: 0, height: 0 });

  // Game Loop falling colors
  const [currentRoundColors, setCurrentRoundColors] = useState(['red', 'blue', 'green']);
  const [nextRoundColors, setNextRoundColors] = useState(['red', 'blue', 'green']);

  // Shared animated value for vertical position of the falling round objects
  const fallingY = useRef(new Animated.Value(-80)).current;

  // Refs for tracking mutable states in the game loop closure safely
  const laneColorsRef = useRef(laneColors);
  const scoreRef = useRef(score);
  const nextRoundColorsRef = useRef(nextRoundColors);
  const livesRef = useRef(lives);

  // Animation values for visual polish (match/mismatch feedback)
  const scoreScale = useRef(new Animated.Value(1)).current;
  const livesScale = useRef(new Animated.Value(1)).current;
  const boardShakeX = useRef(new Animated.Value(0)).current;
  const flashOpacity = useRef(new Animated.Value(0)).current;
  const [flashColor, setFlashColor] = useState('rgba(52, 199, 89, 0.25)');
  const [showGameOverModal, setShowGameOverModal] = useState(false);
  const [finalScore, setFinalScore] = useState(0);
  const [isNewBest, setIsNewBest] = useState(false);

  // Synchronize refs on state changes
  useEffect(() => {
    laneColorsRef.current = laneColors;
  }, [laneColors]);

  useEffect(() => {
    scoreRef.current = score;
  }, [score]);

  useEffect(() => {
    nextRoundColorsRef.current = nextRoundColors;
  }, [nextRoundColors]);

  useEffect(() => {
    livesRef.current = lives;
  }, [lives]);

  // Load high score on initial mount
  useEffect(() => {
    const loadHighScore = async () => {
      try {
        const savedScore = await AsyncStorage.getItem('high_score');
        if (savedScore !== null) {
          setHighScore(parseInt(savedScore, 10));
        }
      } catch (error) {
        console.log('Failed to load high score:', error);
      }
    };
    loadHighScore();
  }, []);

  // Update and save high score when the current score surpasses it
  useEffect(() => {
    if (score > highScore) {
      setHighScore(score);
      const saveHighScore = async () => {
        try {
          await AsyncStorage.setItem('high_score', score.toString());
        } catch (error) {
          console.log('Failed to save high score:', error);
        }
      };
      saveHighScore();
    }
  }, [score, highScore]);

  const handleStartGame = () => {
    setShowGameOverModal(false);
    setScore(0);
    setLives(3);
    setLaneColors(['red', 'blue', 'green']);
    
    // Initialize primary game colors
    const firstRound = shuffleColors();
    const secondRound = shuffleColors();
    setCurrentRoundColors(firstRound);
    setNextRoundColors(secondRound);
    
    setGameStarted(true);
  };

  const handleBoardLayout = (event) => {
    const { width, height } = event.nativeEvent.layout;
    setBoardDimensions({ width, height });
  };

  const handleDragRelease = (color, currentLane, targetLane) => {
    if (currentLane === targetLane) return;

    const otherColor = laneColors[targetLane];
    const newLaneColors = [...laneColors];
    newLaneColors[currentLane] = otherColor;
    newLaneColors[targetLane] = color;
    setLaneColors(newLaneColors);
  };

  // Evaluates lane matches and updates score/lives at check line impact
  const evaluateRound = () => {
    const playerLanes = laneColorsRef.current;
    const fallingLanes = currentRoundColors;

    let allMatch = true;
    for (let i = 0; i < 3; i++) {
      if (playerLanes[i] !== fallingLanes[i]) {
        allMatch = false;
        break;
      }
    }

    if (allMatch) {
      setScore((s) => s + 1);

      // Play success visual effects (glowing green screen flash + scale score card)
      setFlashColor('rgba(52, 199, 89, 0.22)');
      Animated.parallel([
        Animated.sequence([
          Animated.timing(flashOpacity, { toValue: 1, duration: 80, useNativeDriver: true }),
          Animated.timing(flashOpacity, { toValue: 0, duration: 350, useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.spring(scoreScale, { toValue: 1.35, tension: 70, friction: 5, useNativeDriver: true }),
          Animated.spring(scoreScale, { toValue: 1, tension: 50, friction: 5, useNativeDriver: true }),
        ])
      ]).start();

      // Move to next round
      setCurrentRoundColors(nextRoundColorsRef.current);
      setNextRoundColors(shuffleColors());
    } else {
      const nextLives = livesRef.current - 1;
      setLives(nextLives);

      // Play mismatch failure effects (red screen flash + screen shake + scale lives card)
      setFlashColor('rgba(255, 59, 48, 0.3)');
      Animated.parallel([
        Animated.sequence([
          Animated.timing(flashOpacity, { toValue: 1, duration: 80, useNativeDriver: true }),
          Animated.timing(flashOpacity, { toValue: 0, duration: 350, useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.spring(livesScale, { toValue: 1.35, tension: 70, friction: 5, useNativeDriver: true }),
          Animated.spring(livesScale, { toValue: 1, tension: 50, friction: 5, useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.timing(boardShakeX, { toValue: -14, duration: 45, useNativeDriver: true }),
          Animated.timing(boardShakeX, { toValue: 14, duration: 45, useNativeDriver: true }),
          Animated.timing(boardShakeX, { toValue: -10, duration: 45, useNativeDriver: true }),
          Animated.timing(boardShakeX, { toValue: 10, duration: 45, useNativeDriver: true }),
          Animated.timing(boardShakeX, { toValue: -6, duration: 45, useNativeDriver: true }),
          Animated.timing(boardShakeX, { toValue: 6, duration: 45, useNativeDriver: true }),
          Animated.timing(boardShakeX, { toValue: 0, duration: 45, useNativeDriver: true }),
        ])
      ]).start();

      if (nextLives <= 0) {
        setGameStarted(false);
        setFinalScore(scoreRef.current);
        setIsNewBest(scoreRef.current >= highScore && scoreRef.current > 0);
        setShowGameOverModal(true);
      } else {
        // Move to next round only if game is not over
        setCurrentRoundColors(nextRoundColorsRef.current);
        setNextRoundColors(shuffleColors());
      }
    }
  };

  // The Game Loop Animation Trigger
  useEffect(() => {
    let animation;

    if (gameStarted && boardDimensions.height > 0) {
      // Start slightly off-screen (above board boundary container)
      fallingY.setValue(-80);

      // Check line sits just above player blocks: boardHeight - margins - block height
      const targetY = boardDimensions.height - BLOCK_SIZE - 20;

      // Dynamic speed curve: reduce duration by 150ms per point, clamped at 1.2s minimum
      const BASE_DURATION = 4500;
      const DECREMENT_PER_SCORE = 150;
      const MIN_DURATION = 1200;
      const currentDuration = Math.max(
        MIN_DURATION,
        BASE_DURATION - scoreRef.current * DECREMENT_PER_SCORE
      );

      // Animate fallingY from -80 to target check line
      animation = Animated.timing(fallingY, {
        toValue: targetY,
        duration: currentDuration,
        useNativeDriver: false,
      });

      animation.start(({ finished }) => {
        if (finished) {
          evaluateRound();
        }
      });
    }

    return () => {
      if (animation) animation.stop();
    };
  }, [currentRoundColors, gameStarted, boardDimensions.height]);

  return (
    <LinearGradient
      colors={['#0F0C20', '#15102A', '#0B0914']}
      style={styles.container}
    >
      <StatusBar style="light" />
      <SafeAreaView style={styles.safeArea}>
        
        {/* Header Section */}
        {!gameStarted && (
          <View style={styles.headerContainer}>
            <Text style={styles.titleText}>
              COLOR <Text style={styles.titleHighlight}>SHIFT</Text>
            </Text>
            <Text style={styles.subtitleText}>
              Test Your Reflexes & Colors
            </Text>
          </View>
        )}

        {/* Stats Panel */}
        <View style={styles.statsContainer}>
          <Animated.View style={[styles.statCard, { transform: [{ scale: scoreScale }] }]}>
            <Text style={styles.statLabel}>SCORE</Text>
            <Text style={styles.statValue}>{score}</Text>
          </Animated.View>

          <View style={styles.statCard}>
            <Text style={styles.statLabel}>BEST</Text>
            <Text style={styles.statValue}>{highScore}</Text>
          </View>

          <Animated.View style={[styles.statCard, { transform: [{ scale: livesScale }] }]}>
            <Text style={styles.statLabel}>LIVES</Text>
            <View style={styles.livesWrapper}>
              {Array.from({ length: 3 }).map((_, index) => (
                <Text 
                  key={index} 
                  style={[
                    styles.heartIcon, 
                    index >= lives && styles.heartLost
                  ]}
                >
                  ❤️
                </Text>
              ))}
            </View>
          </Animated.View>
        </View>

        {/* Main Content Area */}
        {gameStarted ? (
          <Animated.View style={[styles.gameArea, { transform: [{ translateX: boardShakeX }] }]}>
            
            {/* Next Wave Color Arrangement Preview */}
            <View style={styles.previewBanner}>
              <Text style={styles.previewLabel}>NEXT WAVE:</Text>
              <View style={styles.previewDotsContainer}>
                {nextRoundColors.map((color, index) => (
                  <View key={index} style={[styles.previewDot, styles[`${color}Dot`]]} />
                ))}
              </View>
            </View>

            {/* Control Buttons */}
            <View style={styles.controlsRow}>
              <TouchableOpacity 
                style={[styles.actionBtn, styles.restartBtn]}
                onPress={handleStartGame}
                activeOpacity={0.8}
              >
                <Text style={styles.restartBtnText}>RESTART GAME</Text>
              </TouchableOpacity>

              <TouchableOpacity 
                style={[styles.actionBtn, styles.quitBtn]}
                onPress={() => setGameStarted(false)}
                activeOpacity={0.7}
              >
                <Text style={styles.quitBtnText}>QUIT GAME</Text>
              </TouchableOpacity>
            </View>

            {/* The Game Board Container */}
            <View style={styles.boardContainer} onLayout={handleBoardLayout}>
              
              {/* Lane guidelines */}
              <View style={[styles.lane, styles.leftLaneBorder]}>
                <View style={styles.laneGuideline} />
              </View>
              <View style={[styles.lane, styles.centerLaneBorder]}>
                <View style={styles.laneGuideline} />
              </View>
              <View style={styles.lane}>
                <View style={styles.laneGuideline} />
              </View>

              {/* Dashed Check Line just above player blocks */}
              <View style={styles.checkLine} />

              {/* Screen Flash Overlay */}
              <Animated.View 
                style={[
                  styles.flashOverlay, 
                  { 
                    backgroundColor: flashColor, 
                    opacity: flashOpacity 
                  }
                ]} 
                pointerEvents="none"
              />

              {/* Falling Orbs */}
              {boardDimensions.height > 0 && currentRoundColors.map((color, index) => {
                const laneWidth = boardDimensions.width / 3;
                const orbLeft = index * laneWidth + (laneWidth - BLOCK_SIZE) / 2;
                
                const orbStyles = {
                  red: styles.redOrb,
                  blue: styles.blueOrb,
                  green: styles.greenOrb,
                };

                return (
                  <Animated.View
                    key={`${color}-${index}`}
                    style={[
                      styles.fallingOrb,
                      orbStyles[color],
                      {
                        left: orbLeft,
                        top: fallingY,
                      }
                    ]}
                  />
                );
              })}

              {/* Player Blocks */}
              {boardDimensions.width > 0 && laneColors.map((color, index) => (
                <DraggableBlock
                  key={color}
                  color={color}
                  currentLane={index}
                  laneWidth={boardDimensions.width / 3}
                  onDragRelease={handleDragRelease}
                />
              ))}

            </View>

          </Animated.View>
        ) : (
          // Welcome Screen
          <View style={styles.welcomeArea}>
            <View style={styles.actionContainer}>
              <View style={styles.howToPlayCard}>
                <Text style={styles.howToPlayTitle}>How to play</Text>
                <View style={styles.howToPlayDots}>
                  <View style={[styles.previewDot, styles.redDot]} />
                  <View style={[styles.previewDot, styles.blueDot]} />
                  <View style={[styles.previewDot, styles.greenDot]} />
                </View>
                <Text style={styles.howToPlayText}>
                  Drag your blocks to match the falling colors before they hit the line
                </Text>
              </View>

              {highScore > 0 && (
                <View style={styles.highScoreBadge}>
                  <Text style={styles.highScoreBadgeLabel}>🏆 PERSONAL BEST: {highScore}</Text>
                </View>
              )}

              <TouchableOpacity 
                style={styles.startButton} 
                onPress={handleStartGame}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={['#FF007A', '#7928CA']}
                  style={styles.gradientButton}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                >
                  <Text style={styles.startButtonText}>START GAME  →</Text>
                </LinearGradient>
              </TouchableOpacity>

              <Text style={styles.livesHintText}>3 lives · score climbs as you go</Text>
            </View>

            <View style={styles.footer}>
              <View style={styles.footerDivider} />
              <Text style={styles.footerText}>Designed for iOS & Android with Expo Go</Text>
            </View>
          </View>
        )}

        <Modal
          visible={showGameOverModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowGameOverModal(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              {isNewBest && (
                <View style={styles.newBestBadge}>
                  <Text style={styles.newBestBadgeText}>🏆 NEW BEST!</Text>
                </View>
              )}

              <Text style={styles.modalTitle}>GAME OVER</Text>

              <View style={styles.modalScoreRow}>
                <View style={styles.modalScoreBlock}>
                  <Text style={styles.modalScoreLabel}>SCORE</Text>
                  <Text style={styles.modalScoreValue}>{finalScore}</Text>
                </View>
                <View style={styles.modalScoreBlock}>
                  <Text style={styles.modalScoreLabel}>BEST</Text>
                  <Text style={styles.modalScoreValue}>{Math.max(finalScore, highScore)}</Text>
                </View>
              </View>

              <Text style={styles.modalSubtitle}>
                You ran out of lives! Match all 3 colors before they hit the line.
              </Text>

              <TouchableOpacity
                style={styles.modalPlayAgainBtn}
                onPress={handleStartGame}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={['#FF007A', '#7928CA']}
                  style={styles.modalPlayAgainGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                >
                  <Text style={styles.modalPlayAgainText}>PLAY AGAIN</Text>
                </LinearGradient>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setShowGameOverModal(false)}
                activeOpacity={0.7}
              >
                <Text style={styles.modalCloseText}>CLOSE</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 20,
    paddingHorizontal: 20,
  },
  headerContainer: {
    alignItems: 'center',
    marginTop: 20,
  },
  titleText: {
    fontSize: 40,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 2,
    textShadowColor: 'rgba(255, 0, 122, 0.4)',
    textShadowOffset: { width: 0, height: 4 },
    textShadowRadius: 15,
  },
  titleHighlight: {
    color: '#FF007A',
  },
  subtitleText: {
    fontSize: 13,
    color: '#A099C0',
    marginTop: 6,
    letterSpacing: 1,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    marginVertical: 15,
  },
  statCard: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 16,
    paddingVertical: 12,
    marginHorizontal: 6,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  statLabel: {
    fontSize: 11,
    color: '#A099C0',
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 4,
  },
  statValue: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  livesWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 31,
  },
  heartIcon: {
    fontSize: 18,
    marginHorizontal: 2,
  },
  heartLost: {
    opacity: 0.25,
  },
  
  // Game Play Area Layout
  gameArea: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  previewBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 6,
    paddingHorizontal: 15,
    marginBottom: 8,
  },
  previewLabel: {
    fontSize: 11,
    color: '#A099C0',
    fontWeight: '700',
    letterSpacing: 1.2,
    marginRight: 10,
  },
  previewDotsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  previewDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginHorizontal: 4,
  },
  redDot: { backgroundColor: '#FF3B30' },
  blueDot: { backgroundColor: '#007AFF' },
  greenDot: { backgroundColor: '#34C759' },

  boardContainer: {
    flex: 1,
    flexDirection: 'row',
    width: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.02)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 24,
    marginVertical: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  lane: {
    flex: 1,
    alignItems: 'center',
    position: 'relative',
  },
  leftLaneBorder: {
    borderRightWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.05)',
  },
  centerLaneBorder: {
    borderRightWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.05)',
  },
  laneGuideline: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.02)',
    borderStyle: 'dashed',
  },
  checkLine: {
    position: 'absolute',
    bottom: 84, // Sit right above player blocks (20 margin + 54 height + 10 margin)
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderStyle: 'dashed',
    borderWidth: 0.5,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  playerBlock: {
    width: BLOCK_SIZE,
    height: BLOCK_SIZE,
    borderRadius: 16,
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    position: 'absolute',
    bottom: 20,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 12,
    elevation: 10,
  },
  fallingOrb: {
    width: BLOCK_SIZE,
    height: BLOCK_SIZE,
    borderRadius: BLOCK_SIZE / 2, // Rounded sphere shapes
    position: 'absolute',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 12,
    elevation: 8,
  },
  
  // Neon Colors and Shadows for player blocks
  redBlock: {
    backgroundColor: '#FF3B30',
    shadowColor: '#FF3B30',
  },
  blueBlock: {
    backgroundColor: '#007AFF',
    shadowColor: '#007AFF',
  },
  greenBlock: {
    backgroundColor: '#34C759',
    shadowColor: '#34C759',
  },

  // Neon Colors and Shadows for falling objects
  redOrb: {
    backgroundColor: '#FF3B30',
    shadowColor: '#FF3B30',
  },
  blueOrb: {
    backgroundColor: '#007AFF',
    shadowColor: '#007AFF',
  },
  greenOrb: {
    backgroundColor: '#34C759',
    shadowColor: '#34C759',
  },

  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    paddingHorizontal: 6,
    marginBottom: 10,
  },
  actionBtn: {
    flex: 1,
    borderRadius: 20,
    paddingVertical: 12,
    alignItems: 'center',
    marginHorizontal: 6,
    borderWidth: 1.5,
  },
  restartBtn: {
    backgroundColor: '#7928CA',
    borderColor: 'rgba(255, 255, 255, 0.15)',
    shadowColor: '#7928CA',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 4,
  },
  restartBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  quitBtn: {
    backgroundColor: 'transparent',
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  quitBtnText: {
    color: '#A099C0',
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 1.2,
  },

  // Welcome Screen Specifics
  welcomeArea: {
    flex: 1,
    width: '100%',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  howToPlayCard: {
    width: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 18,
    paddingVertical: 18,
    paddingHorizontal: 20,
    alignItems: 'center',
    marginBottom: 28,
  },
  howToPlayTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 12,
  },
  howToPlayDots: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  howToPlayText: {
    fontSize: 13,
    color: '#A099C0',
    textAlign: 'center',
    lineHeight: 19,
  },
  livesHintText: {
    fontSize: 12,
    color: '#6F6A90',
    marginTop: 14,
    letterSpacing: 0.5,
  },
  actionContainer: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  startButton: {
    width: '100%',
    height: 60,
    borderRadius: 30,
    shadowColor: '#FF007A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 8,
  },
  gradientButton: {
    width: '100%',
    height: '100%',
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
  },
  startButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 2,
  },
  footer: {
    marginBottom: 10,
    alignItems: 'center',
  },
  footerDivider: {
    width: 40,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    marginBottom: 10,
  },
  footerText: {
    fontSize: 11,
    color: '#555070',
    letterSpacing: 0.5,
  },
  highScoreBadge: {
    backgroundColor: 'rgba(255, 230, 0, 0.1)',
    borderColor: 'rgba(255, 230, 0, 0.25)',
    borderWidth: 1.5,
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 20,
    marginBottom: 25,
    shadowColor: '#FFE600',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 3,
  },
  highScoreBadgeLabel: {
    fontSize: 13,
    color: '#FFE600',
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  flashOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 50,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(5, 3, 15, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 30,
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#15102A',
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    paddingVertical: 28,
    paddingHorizontal: 24,
    alignItems: 'center',
    shadowColor: '#FF007A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
  newBestBadge: {
    backgroundColor: 'rgba(255, 230, 0, 0.12)',
    borderColor: 'rgba(255, 230, 0, 0.3)',
    borderWidth: 1.5,
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 14,
    marginBottom: 14,
  },
  newBestBadgeText: {
    color: '#FFE600',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
  },
  modalTitle: {
    fontSize: 26,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 2,
    marginBottom: 18,
    textShadowColor: 'rgba(255, 0, 122, 0.4)',
    textShadowOffset: { width: 0, height: 3 },
    textShadowRadius: 10,
  },
  modalScoreRow: {
    flexDirection: 'row',
    marginBottom: 18,
  },
  modalScoreBlock: {
    alignItems: 'center',
    marginHorizontal: 20,
  },
  modalScoreLabel: {
    fontSize: 11,
    color: '#A099C0',
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 4,
  },
  modalScoreValue: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  modalSubtitle: {
    fontSize: 13,
    color: '#A099C0',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 22,
  },
  modalPlayAgainBtn: {
    width: '100%',
    height: 52,
    borderRadius: 26,
    marginBottom: 10,
    shadowColor: '#FF007A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  modalPlayAgainGradient: {
    width: '100%',
    height: '100%',
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalPlayAgainText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  modalCloseBtn: {
    paddingVertical: 10,
  },
  modalCloseText: {
    color: '#6F6A90',
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 1,
  },
});
