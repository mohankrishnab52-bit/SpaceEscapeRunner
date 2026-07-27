import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useEffect, useRef, useState } from "react";
import {
  Dimensions,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

const SCREEN_WIDTH = Dimensions.get("window").width;

// Width of spaceship
const SHIP_WIDTH = 70;

// Approx visual height of the ship graphic (nose + body)
const SHIP_HEIGHT = 75;

// How far the ship sits above the bottom edge (matches shipContainer style)
const SHIP_BOTTOM_OFFSET = 70;

// Amount spaceship moves every click
const MOVE_DISTANCE = 25;

// Obstacle size
const OBSTACLE_WIDTH = 40;
const OBSTACLE_HEIGHT = 40;

// Starting fall speed (pixels per tick) and spawn rate (ticks between spawns)
const BASE_OBSTACLE_SPEED = 6;
const BASE_SPAWN_INTERVAL_TICKS = 25;

// Difficulty ramps up every DIFFICULTY_STEP points of score
const DIFFICULTY_STEP = 30;

// Each difficulty level: obstacles fall this much faster...
const SPEED_INCREASE_PER_LEVEL = 1;
// ...and spawn this many ticks sooner
const SPAWN_DECREASE_PER_LEVEL = 2;

// Caps so the game never becomes literally impossible
const MAX_OBSTACLE_SPEED = 18;
const MIN_SPAWN_INTERVAL_TICKS = 8;

// Key used to save/load the high score on the device
const HIGH_SCORE_STORAGE_KEY = "spaceEscapeRunner_highScore";

// How often the game loop runs, in milliseconds (lower = smoother, more CPU)
const TICK_MS = 50;

// Score gained per tick while the game is running
const SCORE_PER_TICK = 1;

// Shape of a single obstacle: a unique id, and an x/y pixel position
type Obstacle = {
  id: number;
  x: number;
  y: number;
};

export default function HomeScreen() {
  // ----- STATE -----

  // Score, now updated automatically by the game loop
  const [score, setScore] = useState(0);

  // Best score ever achieved, loaded from and saved to the device
  const [highScore, setHighScore] = useState(0);

  // Whether the game screen is currently showing
  const [gameStarted, setGameStarted] = useState(false);

  // Whether the player has crashed
  const [gameOver, setGameOver] = useState(false);

  // Spaceship horizontal position
  const [shipX, setShipX] = useState((SCREEN_WIDTH - SHIP_WIDTH) / 2);

  // List of obstacles currently on screen, each: { id, x, y }
  const [obstacles, setObstacles] = useState<Obstacle[]>([]);

  // Real pixel height of the game area, measured after it renders
  const [gameAreaHeight, setGameAreaHeight] = useState(0);

  // ----- REFS -----
  // Refs hold a "live" value that the game loop can read without
  // needing to restart the interval every time the value changes.
  const shipXRef = useRef(shipX);
  const gameAreaHeightRef = useRef(gameAreaHeight);
  const tickCountRef = useRef(0);
  const nextObstacleId = useRef(0);
  const scoreRef = useRef(score);

  // Keep the refs in sync whenever the real state changes
  useEffect(() => {
    shipXRef.current = shipX;
  }, [shipX]);

  useEffect(() => {
    gameAreaHeightRef.current = gameAreaHeight;
  }, [gameAreaHeight]);

  useEffect(() => {
    scoreRef.current = score;
  }, [score]);

  // Load the saved high score once, when the screen first mounts
  useEffect(() => {
    const loadHighScore = async () => {
      try {
        const stored = await AsyncStorage.getItem(HIGH_SCORE_STORAGE_KEY);
        if (stored !== null) {
          setHighScore(parseInt(stored, 10));
        }
      } catch (error) {
        console.log("Failed to load high score:", error);
      }
    };
    loadHighScore();
  }, []);

  // Whenever a game ends, check if we beat the high score and save it
  useEffect(() => {
    if (!gameOver) return;

    if (score > highScore) {
      setHighScore(score);
      AsyncStorage.setItem(HIGH_SCORE_STORAGE_KEY, String(score)).catch(
        (error) => console.log("Failed to save high score:", error)
      );
    }
  }, [gameOver]);

  // ----- SHIP CONTROLS -----

  const moveLeft = () => {
    setShipX((previousPosition) =>
      Math.max(0, previousPosition - MOVE_DISTANCE)
    );
  };

  const moveRight = () => {
    setShipX((previousPosition) =>
      Math.min(SCREEN_WIDTH - SHIP_WIDTH, previousPosition + MOVE_DISTANCE)
    );
  };

  // ----- START / RESTART -----

  const startGame = () => {
    setScore(0);
    setObstacles([]);
    tickCountRef.current = 0;
    setShipX((SCREEN_WIDTH - SHIP_WIDTH) / 2);
    setGameOver(false);
    setGameStarted(true);
  };

  // ----- GAME LOOP -----
  // This effect starts a repeating timer whenever the game is active,
  // and cleans that timer up when the game stops or the component unmounts.
  useEffect(() => {
    if (!gameStarted || gameOver) return;

    const intervalId = setInterval(() => {
      tickCountRef.current += 1;

      // Score climbs automatically over time
      setScore((previousScore) => previousScore + SCORE_PER_TICK);

      setObstacles((previousObstacles) => {
        // Work out current difficulty from the live score.
        // Every DIFFICULTY_STEP points, obstacles get faster and
        // spawn more often, up to the MAX/MIN caps.
        const difficultyLevel = Math.floor(
          scoreRef.current / DIFFICULTY_STEP
        );

        const currentSpeed = Math.min(
          MAX_OBSTACLE_SPEED,
          BASE_OBSTACLE_SPEED + difficultyLevel * SPEED_INCREASE_PER_LEVEL
        );

        const currentSpawnInterval = Math.max(
          MIN_SPAWN_INTERVAL_TICKS,
          BASE_SPAWN_INTERVAL_TICKS - difficultyLevel * SPAWN_DECREASE_PER_LEVEL
        );

        // Move every obstacle down, and drop any that fell off the bottom
        let updated = previousObstacles
          .map((obstacle) => ({
            ...obstacle,
            y: obstacle.y + currentSpeed,
          }))
          .filter((obstacle) => obstacle.y < gameAreaHeightRef.current);

        // Spawn a new obstacle once we've waited long enough at the
        // CURRENT (difficulty-adjusted) spawn interval
        if (tickCountRef.current % currentSpawnInterval === 0) {
          const randomX = Math.random() * (SCREEN_WIDTH - OBSTACLE_WIDTH);
          updated.push({
            id: nextObstacleId.current++,
            x: randomX,
            y: -OBSTACLE_HEIGHT, // start just above the visible area
          });
        }

        // ----- COLLISION CHECK -----
        // Work out the ship's bounding box in real pixel coordinates
        const shipTop =
          gameAreaHeightRef.current - SHIP_BOTTOM_OFFSET - SHIP_HEIGHT;
        const shipBottom = gameAreaHeightRef.current - SHIP_BOTTOM_OFFSET;
        const shipLeft = shipXRef.current;
        const shipRight = shipXRef.current + SHIP_WIDTH;

        const hit = updated.some((obstacle) => {
          const obstacleTop = obstacle.y;
          const obstacleBottom = obstacle.y + OBSTACLE_HEIGHT;
          const obstacleLeft = obstacle.x;
          const obstacleRight = obstacle.x + OBSTACLE_WIDTH;

          // Two boxes overlap if they overlap on BOTH axes
          const verticalOverlap =
            obstacleBottom > shipTop && obstacleTop < shipBottom;
          const horizontalOverlap =
            obstacleRight > shipLeft && obstacleLeft < shipRight;

          return verticalOverlap && horizontalOverlap;
        });

        if (hit) {
          setGameOver(true);
        }

        return updated;
      });
    }, TICK_MS);

    // Cleanup: stop the timer when the game ends or screen unmounts
    return () => clearInterval(intervalId);
  }, [gameStarted, gameOver]);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>🚀 Space Escape Runner</Text>

      <Text style={styles.score}>Current Score : {score}</Text>
      <Text style={styles.highScore}>High Score : {highScore}</Text>

      {!gameStarted || gameOver ? (
        <Pressable style={styles.startButton} onPress={startGame}>
          <Text style={styles.buttonText}>
            {gameOver ? "TRY AGAIN" : "START GAME"}
          </Text>
        </Pressable>
      ) : (
        <View
          style={styles.gameArea}
          onLayout={(event) =>
            setGameAreaHeight(event.nativeEvent.layout.height)
          }
        >
          {/* Obstacles */}
          {obstacles.map((obstacle) => (
            <View
              key={obstacle.id}
              style={[
                styles.obstacle,
                { left: obstacle.x, top: obstacle.y },
              ]}
            />
          ))}

          {/* Spaceship */}
          <View style={[styles.shipContainer, { left: shipX }]}>
            <View style={styles.shipTop} />
            <View style={styles.shipBody} />
            <View style={styles.leftWing} />
            <View style={styles.rightWing} />
          </View>
        </View>
      )}

      {gameOver && (
        <Text style={styles.gameOverText}>
          {score >= highScore ? "🏆 New High Score!" : "💥 Game Over"}
        </Text>
      )}

      {gameStarted && !gameOver && (
        <View style={styles.controls}>
          <Pressable style={styles.controlButton} onPress={moveLeft}>
            <Text style={styles.buttonText}>◀ Move Left</Text>
          </Pressable>

          <Pressable style={styles.controlButton} onPress={moveRight}>
            <Text style={styles.buttonText}>Move Right ▶</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#06132A",
    alignItems: "center",
    paddingTop: 60,
  },

  title: {
    fontSize: 30,
    fontWeight: "bold",
    color: "white",
    marginBottom: 20,
  },

  score: {
    color: "#FFD700",
    fontSize: 22,
    marginBottom: 6,
  },

  highScore: {
    color: "#90CAF9",
    fontSize: 16,
    marginBottom: 20,
  },

  startButton: {
    backgroundColor: "#2563EB",
    paddingHorizontal: 40,
    paddingVertical: 15,
    borderRadius: 12,
  },

  buttonText: {
    color: "white",
    fontWeight: "bold",
    fontSize: 18,
  },

  gameArea: {
    flex: 1,
    width: "100%",
    position: "relative",
  },

  obstacle: {
    position: "absolute",
    width: OBSTACLE_WIDTH,
    height: OBSTACLE_HEIGHT,
    backgroundColor: "#FF5252",
    borderRadius: 6,
  },

  shipContainer: {
    position: "absolute",
    bottom: 70,
    width: SHIP_WIDTH,
    alignItems: "center",
  },

  shipTop: {
    width: 0,
    height: 0,
    borderLeftWidth: 18,
    borderRightWidth: 18,
    borderBottomWidth: 30,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderBottomColor: "#00E5FF",
  },

  shipBody: {
    width: 30,
    height: 45,
    backgroundColor: "#2979FF",
    borderRadius: 8,
    marginTop: -2,
  },

  leftWing: {
    position: "absolute",
    top: 35,
    left: 0,
    width: 18,
    height: 25,
    backgroundColor: "#90CAF9",
    transform: [{ rotate: "-25deg" }],
  },

  rightWing: {
    position: "absolute",
    top: 35,
    right: 0,
    width: 18,
    height: 25,
    backgroundColor: "#90CAF9",
    transform: [{ rotate: "25deg" }],
  },

  gameOverText: {
    color: "#FF5252",
    fontSize: 20,
    fontWeight: "bold",
    marginBottom: 10,
  },

  controls: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "space-evenly",
    marginBottom: 40,
  },

  controlButton: {
    backgroundColor: "#1E40AF",
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderRadius: 12,
  },
});
