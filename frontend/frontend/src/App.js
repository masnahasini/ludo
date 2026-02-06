import React, { useState, useEffect, useRef } from 'react';
import './App.css';

function App() {
  // State to store all behavioral data we're tracking
  const [behaviorData, setBehaviorData] = useState({
    totalClicks: 0,
    rageClicks: 0,           // Multiple clicks in same spot (frustration signal)
    idleTime: 0,             // Seconds since last activity
    avgMouseSpeed: 0,        // Average mouse movement speed (pixels per second)
    hesitationEvents: 0,    // Count of slow mouse movements
    lastClickPosition: null, // Track where last click happened
    clickHistory: []        // Store recent clicks to detect rage clicks
  });

  // Refs to store values that don't trigger re-renders
  const lastMouseMoveTime = useRef(Date.now());
  const lastMousePosition = useRef({ x: 0, y: 0 });
  const mouseSpeeds = useRef([]); // Array to store recent mouse speeds
  const lastActivityTime = useRef(Date.now());
  const idleIntervalRef = useRef(null);
  const sendDataIntervalRef = useRef(null);

  // State to track backend connection status
  const [backendStatus, setBackendStatus] = useState({
    connected: false,
    lastSent: null,
    error: null
  });

  // Function to calculate distance between two points (for mouse speed)
  const calculateDistance = (x1, y1, x2, y2) => {
    return Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));
  };

  // Function to detect if this is a "rage click" (same spot, multiple times)
  const detectRageClick = (x, y, clickHistory) => {
    const RAGE_CLICK_DISTANCE = 10; // pixels - clicks within this distance count as "same spot"
    const RAGE_CLICK_TIME = 2000;  // milliseconds - clicks within this time window
    
    const now = Date.now();
    
    // Check if there's a recent click very close to this position
    for (let click of clickHistory) {
      const distance = calculateDistance(x, y, click.x, click.y);
      const timeDiff = now - click.timestamp;
      
      if (distance < RAGE_CLICK_DISTANCE && timeDiff < RAGE_CLICK_TIME) {
        return true; // This is a rage click!
      }
    }
    
    return false;
  };

  // Handle mouse clicks
  const handleClick = (e) => {
    const x = e.clientX;
    const y = e.clientY;
    const now = Date.now();
    
    // Check if this is a rage click
    const isRageClick = detectRageClick(x, y, behaviorData.clickHistory);
    
    // Update click history (keep last 10 clicks for rage detection)
    const newClickHistory = [
      ...behaviorData.clickHistory.slice(-9), // Keep last 9
      { x, y, timestamp: now }
    ];
    
    // Update state
    setBehaviorData(prev => ({
      ...prev,
      totalClicks: prev.totalClicks + 1,
      rageClicks: isRageClick ? prev.rageClicks + 1 : prev.rageClicks,
      lastClickPosition: { x, y },
      clickHistory: newClickHistory,
      idleTime: 0 // Reset idle time on activity
    }));
    
    lastActivityTime.current = now;
  };

  // Handle mouse movement (to track speed and hesitation)
  const handleMouseMove = (e) => {
    const now = Date.now();
    const currentX = e.clientX;
    const currentY = e.clientY;
    
    // Calculate time since last mouse move
    const timeDiff = (now - lastMouseMoveTime.current) / 1000; // Convert to seconds
    
    if (timeDiff > 0) {
      // Calculate distance moved
      const distance = calculateDistance(
        lastMousePosition.current.x,
        lastMousePosition.current.y,
        currentX,
        currentY
      );
      
      // Calculate speed (pixels per second)
      const speed = distance / timeDiff;
      
      // Store speed (keep last 20 speeds for average)
      mouseSpeeds.current = [
        ...mouseSpeeds.current.slice(-19),
        speed
      ];
      
      // Calculate average speed
      const avgSpeed = mouseSpeeds.current.reduce((a, b) => a + b, 0) / mouseSpeeds.current.length;
      
      // Detect hesitation: very slow movement (< 50 pixels/second)
      const isHesitation = speed < 50 && speed > 0;
      
      // Update state
      setBehaviorData(prev => ({
        ...prev,
        avgMouseSpeed: Math.round(avgSpeed),
        hesitationEvents: isHesitation ? prev.hesitationEvents + 1 : prev.hesitationEvents,
        idleTime: 0 // Reset idle time on activity
      }));
    }
    
    // Update refs for next calculation
    lastMouseMoveTime.current = now;
    lastMousePosition.current = { x: currentX, y: currentY };
    lastActivityTime.current = now;
  };

  // Handle keyboard activity (reset idle time)
  const handleKeyPress = () => {
    lastActivityTime.current = Date.now();
    setBehaviorData(prev => ({
      ...prev,
      idleTime: 0
    }));
  };

  // Set up idle time tracking (updates every second)
  useEffect(() => {
    idleIntervalRef.current = setInterval(() => {
      const now = Date.now();
      const idleSeconds = Math.floor((now - lastActivityTime.current) / 1000);
      
      setBehaviorData(prev => ({
        ...prev,
        idleTime: idleSeconds
      }));
    }, 1000); // Update every second
    
    // Cleanup on unmount
    return () => {
      if (idleIntervalRef.current) {
        clearInterval(idleIntervalRef.current);
      }
    };
  }, []);

  // Set up event listeners when component mounts
  useEffect(() => {
    // Add event listeners to the window
    window.addEventListener('click', handleClick);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('keydown', handleKeyPress);
    
    // Cleanup: remove listeners when component unmounts
    return () => {
      window.removeEventListener('click', handleClick);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('keydown', handleKeyPress);
    };
  }, [behaviorData.clickHistory]); // Re-run if click history changes

  // Calculate risk score (simple formula for demo - will be replaced by ML in Step 5)
  const calculateRiskScore = () => {
    let risk = 0;
    
    // Rage clicks increase risk significantly
    risk += behaviorData.rageClicks * 0.15;
    
    // Long idle time increases risk
    risk += Math.min(behaviorData.idleTime / 30, 0.3); // Max 0.3 for 30+ seconds idle
    
    // Many hesitation events increase risk
    risk += Math.min(behaviorData.hesitationEvents / 20, 0.2); // Max 0.2
    
    // Very slow mouse movement increases risk
    if (behaviorData.avgMouseSpeed > 0 && behaviorData.avgMouseSpeed < 30) {
      risk += 0.1;
    }
    
    return Math.min(risk, 1.0); // Cap at 1.0 (100% risk)
  };

  // Function to send behavioral data to backend
  const sendDataToBackend = async () => {
    // Backend URL - Flask runs on port 5000
    const BACKEND_URL = 'http://localhost:5000/api/behavior';
    
    // Prepare data to send (only send what backend needs, not internal tracking stuff)
    const dataToSend = {
      timestamp: new Date().toISOString(),
      sessionId: 'demo-session-1', // Simple session ID for demo
      totalClicks: behaviorData.totalClicks,
      rageClicks: behaviorData.rageClicks,
      idleTime: behaviorData.idleTime,
      avgMouseSpeed: behaviorData.avgMouseSpeed,
      hesitationEvents: behaviorData.hesitationEvents,
      riskScore: calculateRiskScore() // Include calculated risk score
    };

    try {
      // Send POST request to backend
      const response = await fetch(BACKEND_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json', // Tell backend we're sending JSON
        },
        body: JSON.stringify(dataToSend) // Convert JavaScript object to JSON string
      });

      if (!response.ok) {
        throw new Error(`Backend responded with status: ${response.status}`);
      }

      // Success! Update status
      setBackendStatus({
        connected: true,
        lastSent: new Date().toLocaleTimeString(),
        error: null
      });

      console.log('✅ Data sent to backend:', dataToSend);
    } catch (error) {
      // Error occurred - backend might not be running
      setBackendStatus({
        connected: false,
        lastSent: null,
        error: error.message
      });
      
      console.warn('⚠️ Failed to send data to backend:', error.message);
      console.warn('💡 Make sure Flask backend is running on http://localhost:5000');
    }
  };

  // Set up automatic data sending every 10 seconds
  useEffect(() => {
    // Send data immediately on mount (first send)
    sendDataToBackend();
    
    // Then set up interval to send every 10 seconds
    sendDataIntervalRef.current = setInterval(() => {
      sendDataToBackend();
    }, 10000); // 10 seconds = 10000 milliseconds
    
    // Cleanup on unmount
    return () => {
      if (sendDataIntervalRef.current) {
        clearInterval(sendDataIntervalRef.current);
      }
    };
  }, [behaviorData]); // Re-run when behavior data changes

  const riskScore = calculateRiskScore();

  return (
    <div className="App">
      <header className="App-header">
        <h1>Customer Exit Prediction - Demo Page</h1>
        <p>This page tracks your behavior to predict churn risk.</p>
        <p>Try clicking around, hesitating, or staying idle to see risk signals!</p>
        
        {/* Backend connection status */}
        <div className={`backend-status ${backendStatus.connected ? 'connected' : 'disconnected'}`}>
          <div className="status-indicator">
            {backendStatus.connected ? '🟢' : '🔴'}
          </div>
          <div className="status-text">
            {backendStatus.connected 
              ? `Connected to backend | Last sent: ${backendStatus.lastSent || 'Never'}`
              : `Backend disconnected | ${backendStatus.error || 'Start Flask backend on port 5000'}`
            }
          </div>
        </div>

        {/* Display real-time behavioral data */}
        <div className="stats-container">
          <h2>📊 Real-Time Behavior Tracking</h2>
          
          <div className="stats-grid">
            <div className="stat-box">
              <div className="stat-label">Total Clicks</div>
              <div className="stat-value">{behaviorData.totalClicks}</div>
            </div>
            
            <div className="stat-box warning">
              <div className="stat-label">Rage Clicks</div>
              <div className="stat-value">{behaviorData.rageClicks}</div>
              <div className="stat-hint">(Multiple clicks in same spot)</div>
            </div>
            
            <div className="stat-box">
              <div className="stat-label">Idle Time</div>
              <div className="stat-value">{behaviorData.idleTime}s</div>
              <div className="stat-hint">(Seconds since last activity)</div>
            </div>
            
            <div className="stat-box">
              <div className="stat-label">Avg Mouse Speed</div>
              <div className="stat-value">{behaviorData.avgMouseSpeed} px/s</div>
              <div className="stat-hint">(Lower = more hesitation)</div>
            </div>
            
            <div className="stat-box">
              <div className="stat-label">Hesitation Events</div>
              <div className="stat-value">{behaviorData.hesitationEvents}</div>
              <div className="stat-hint">(Slow mouse movements)</div>
            </div>
            
            <div className={`stat-box ${riskScore > 0.5 ? 'danger' : riskScore > 0.3 ? 'warning' : 'safe'}`}>
              <div className="stat-label">Churn Risk Score</div>
              <div className="stat-value">{(riskScore * 100).toFixed(1)}%</div>
              <div className="stat-hint">(Higher = more likely to leave)</div>
            </div>
          </div>
        </div>
        
        <div className="instructions">
          <h3>🎮 Try These Behaviors to Increase Risk:</h3>
          <ul>
            <li>Click the same spot multiple times quickly (rage click)</li>
            <li>Move your mouse very slowly (hesitation)</li>
            <li>Stop moving your mouse for 10+ seconds (idle)</li>
            <li>Click many times in frustration</li>
          </ul>
        </div>
      </header>
    </div>
  );
}

export default App;
