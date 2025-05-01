
"use client";

import type { FC } from 'react';
import { Button } from "@/components/ui/button";
import { Phone, Mic, MicOff, Video, VideoOff, ScreenShare, ScreenShareOff, PhoneOff } from "lucide-react";
import { cn } from "@/lib/utils";

interface CallControlsProps {
  isCallActive: boolean; // Indicates if connected to peers in a room
  isCalling: boolean; // Less relevant now, but kept for potential future use
  isMuted: boolean;
  isVideoEnabled: boolean;
  isScreenSharing: boolean;
  onStartCall: () => void; // Kept for interface consistency, but likely disabled
  onHangUp: () => void; // Represents leaving the room/disconnecting
  onToggleMute: () => void;
  onToggleVideo: () => void;
  onToggleScreenShare: () => void;
  disableStartCall?: boolean; // Explicitly disable start call button
  mediaActive: boolean; // Is local media (mic/cam) currently active?
}

const CallControls: FC<CallControlsProps> = ({
  isCallActive,
  isCalling, // Less relevant
  isMuted,
  isVideoEnabled,
  isScreenSharing,
  onStartCall,
  onHangUp,
  onToggleMute,
  onToggleVideo,
  onToggleScreenShare,
  disableStartCall = false,
  mediaActive,
}) => {
  // Adjust size for smaller screens
  const baseButtonClasses = "rounded-full w-10 h-10 sm:w-12 sm:h-12 p-0 flex items-center justify-center shadow-md";
  const iconClasses = "h-4 w-4 sm:h-5 sm:w-5"; // Smaller icons on mobile

  return (
    <div className="flex justify-center items-center gap-2 sm:gap-4 p-2 sm:p-3 bg-card/80 backdrop-blur-sm rounded-full shadow-lg">
      {/* Mute/Unmute Button */}
      <Button
        variant={isMuted ? "destructive" : "secondary"} // Red when muted
        className={cn(baseButtonClasses, !mediaActive && "opacity-50 cursor-not-allowed")}
        onClick={onToggleMute}
        disabled={!mediaActive} // Disable if local media isn't running
        aria-label={isMuted ? "Unmute Microphone" : "Mute Microphone"}
      >
        {isMuted ? <MicOff className={iconClasses} /> : <Mic className={iconClasses} />}
      </Button>

      {/* Video On/Off Button */}
      <Button
        variant={!isVideoEnabled ? "destructive" : "secondary"} // Red when video off
         className={cn(
             baseButtonClasses,
             (!mediaActive || isScreenSharing) && "opacity-50 cursor-not-allowed" // Disable if no media OR if screen sharing
         )}
        onClick={onToggleVideo}
         disabled={!mediaActive || isScreenSharing}
        aria-label={isVideoEnabled ? "Turn Camera Off" : "Turn Camera On"}
      >
        {isVideoEnabled ? <Video className={iconClasses} /> : <VideoOff className={iconClasses} />}
      </Button>

       {/* Screen Share Button */}
       <Button
        variant={isScreenSharing ? "default" : "secondary"} // Primary color when active
         className={cn(
             baseButtonClasses,
             !isCallActive && "opacity-50 cursor-not-allowed" // Disable if not connected to peers
         )}
        onClick={onToggleScreenShare}
        disabled={!isCallActive} // Disable if not connected to peers
        aria-label={isScreenSharing ? "Stop Sharing Screen" : "Share Screen"}
      >
        {isScreenSharing ? <ScreenShareOff className={iconClasses} /> : <ScreenShare className={iconClasses} />}
      </Button>

      {/* Start/End Call Button -> Now primarily Hang Up / Leave Room */}
      {isCallActive ? ( // Show Hang Up button if connected to peers
         <Button
          variant="destructive" // Always red for ending/leaving
           className={cn(baseButtonClasses)}
          onClick={onHangUp}
          aria-label={"Leave Room"}
        >
          <PhoneOff className={iconClasses} />
        </Button>
      ) : (
        // Optionally show a disabled "Start Call" button or hide it completely
        !disableStartCall && (
            <Button
                variant="default"
                className={cn(baseButtonClasses, "bg-green-600 hover:bg-green-700 text-white", "opacity-50 cursor-not-allowed")}
                onClick={onStartCall}
                disabled={true} // Always disabled as joining room handles start
                aria-label="Start Call (Disabled)"
                >
                <Phone className={iconClasses} />
            </Button>
        )
      )}
    </div>
  );
};

export default CallControls;
