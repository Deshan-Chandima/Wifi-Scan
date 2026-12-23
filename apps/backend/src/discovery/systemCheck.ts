import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const NPCAP_PATHS = [
  'C:\\Windows\\System32\\Npcap',
  'C:\\Windows\\System32\\Npcap\\wpcap.dll',
  'C:\\Program Files\\Npcap',
];

export interface NpcapStatus {
  installed: boolean;
  installPathsChecked: string[];
  guidanceUrl: string;
  message: string;
}

export interface PythonAgentStatus {
  available: boolean;
  version: string | null;
  scapyAvailable: boolean;
  message: string;
}

export function detectNpcapLocal(): NpcapStatus {
  const installed = NPCAP_PATHS.some((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });

  return {
    installed,
    installPathsChecked: NPCAP_PATHS,
    guidanceUrl: 'https://npcap.com/#download',
    message: installed
      ? 'Npcap is installed. Optional authorized local packet capture is available when launched with elevated privileges.'
      : 'Npcap is not installed. Core NetScope monitoring (ARP/neighbor/ICMP/mDNS, router adapters, NetFlow/IPFIX/sFlow, DNS API logs) works without Npcap. Install Npcap manually only if you need authorized packet capture.',
  };
}

export async function detectElevation(): Promise<boolean> {
  if (process.platform !== 'win32') {
    return typeof process.getuid === 'function' ? process.getuid() === 0 : false;
  }
  try {
    await execFileAsync('net', ['session'], { timeout: 2500, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

export async function checkPythonAgent(agentDir: string): Promise<PythonAgentStatus> {
  const mainPy = path.join(agentDir, 'src', 'main.py');
  if (!fs.existsSync(mainPy)) {
    return {
      available: false,
      version: null,
      scapyAvailable: false,
      message: `Python helper entrypoint not found at ${mainPy}`,
    };
  }

  for (const bin of ['python', 'py']) {
    try {
      const args = bin === 'py' ? ['-3', mainPy, '--status'] : [mainPy, '--status'];
      const { stdout } = await execFileAsync(bin, args, {
        timeout: 4000,
        windowsHide: true,
      });
      const parsed = JSON.parse(stdout) as {
        ok?: boolean;
        host?: { pythonVersion?: string };
        scapyAvailable?: boolean;
      };
      if (parsed.ok) {
        return {
          available: true,
          version: parsed.host?.pythonVersion ?? null,
          scapyAvailable: Boolean(parsed.scapyAvailable),
          message: parsed.scapyAvailable
            ? `Python ${parsed.host?.pythonVersion ?? ''} agent ready with Scapy support.`
            : `Python ${parsed.host?.pythonVersion ?? ''} agent ready (Scapy not installed; optional for packet capture).`,
        };
      }
    } catch {
      // try next python binary
    }
  }

  return {
    available: false,
    version: null,
    scapyAvailable: false,
    message: 'Python 3 runtime not reachable. Core Node.js monitoring engines continue to work normally.',
  };
}
