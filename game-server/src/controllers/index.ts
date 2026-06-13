// TODO: This is garbage. RCC managment, image resize/compression, and everything else should be split into their own files
import StdExceptions from '../helpers/Exceptions';
import fs = require('fs');
import path = require('path');
import util = require('util');
import cp = require('child_process');
import pf = require('portfinder');
const sleep = util.promisify(setTimeout);
import os = require('os');
import conf from '../helpers/Config';
import * as models from '../models';
import sharp = require('sharp');
import uuid = require('uuid');
import http = require('http');
import dgram = require('dgram');
let myIp = 'UNKNOWN';
const dockerEnabled: boolean = !conf.dockerDisabled;
console.log('[info] dockerEnabled:',dockerEnabled);
const rccPort = conf.rccPort || 64989; // default: 64989

const isPortAvailable = (port: number): Promise<boolean> => {
    return new Promise((res, rej) => {
        let didAnything = false;
        let timer = setTimeout(() => {
            if (didAnything) return;
            
            console.log('[info] isPortAvailable timeout for',port);
            res(false);
            try {
                server.close();
            }catch(e) {}
            // @ts-ignore
            timer = undefined;
        }, 5 * 1000);
        const server = http.createServer();
        server.on('error', () => {
            if (didAnything) return;
            if (timer) {
                clearTimeout(timer);
            }
            didAnything = true;
            res(false);
        });
        server.on('listening', () => {
            server.close();
            if (didAnything) return;
            console.log('[info] isPortAvailable',port);
            if (timer) {
                clearTimeout(timer);
            }
            didAnything = true;
            sleep(1000).then(() => {
                res(true);
            })
        })
        server.listen(port);
    });
}

const getFreeRccPort = async (skip: number[] = []): Promise<number> => {
    for (let i = 6001; i < 50000; i++) {
        if (skip.includes(i)) continue;
        let avail = await isPortAvailable(i);
        console.log('[info] port available?',i,avail);
        if (avail) {
            return i;
        }
    }
    throw new Error('No ports available');
}

/**
 * Discover the ephemeral UDP port the patched 2020 RCC bound its NetworkServer
 * to for a given jobId.
 */
async function findRccGamePort(jobId: string, timeoutMs = 15_000): Promise<number | null> {
    if (os.platform() !== 'win32') return null;
    const logsDir = path.join(process.env.LOCALAPPDATA || '', 'Roblox', 'logs');
    if (!logsDir || !fs.existsSync(logsDir)) return null;

    const start = Date.now();
    const re = /binding socket on in6addr_any:(\d+)/;
    while (Date.now() - start < timeoutMs) {
        try {
            const files = fs.readdirSync(logsDir)
                .filter(f => f.endsWith('.txt'))
                .map(f => {
                    const full = path.join(logsDir, f);
                    let mtime = 0;
                    try { mtime = fs.statSync(full).mtimeMs; } catch {}
                    return { full, mtime };
                })
                .sort((a, b) => b.mtime - a.mtime);

            for (const { full } of files) {
                let content: string;
                try { content = fs.readFileSync(full, 'utf-8'); } catch { continue; }
                if (!content.includes(jobId)) continue;
                const m = content.match(re);
                if (m) return Number(m[1]);
            }
        } catch (e: any) {
            console.error('[warn] findRccGamePort scan error:', e?.message ?? e);
        }
        await sleep(500);
    }
    return null;
}

function findNetworkServerPortInStdout(stdout: string): number | null {
    const m = stdout.match(/Started network server [^|\r\n]+\|(\d+)/i);
    if (!m) return null;
    const p = Number(m[1]);
    return Number.isFinite(p) ? p : null;
}

async function waitForGameInitialization(game: { stdout: string }, timeoutMs = 30_000): Promise<boolean> {
    const start = Date.now();
    const readyMarker = 'Finished initializing game';
    while (Date.now() - start < timeoutMs) {
        if (game.stdout.includes(readyMarker)) return true;
        await sleep(200);
    }
    return false;
}

/**
 * Stand up a UDP forwarder on `0.0.0.0:publicPort` that bridges to
 * `127.0.0.1:rccPort`. Per-client downstream sockets keep the demux clean.
 */
function startUdpProxy(publicPort: number, rccPort: number, jobId: string): IUdpProxy {
    const pub = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    type ClientEntry = { sock: dgram.Socket; lastSeen: number };
    const clients = new Map<string, ClientEntry>();
    const idleTimeoutMs = 60_000;

    pub.on('message', (msg: Buffer, rinfo: dgram.RemoteInfo) => {
        const key = `${rinfo.address}:${rinfo.port}`;
        let entry = clients.get(key);
        if (!entry) {
            const sock = dgram.createSocket('udp4');
            sock.on('message', (rccMsg: Buffer) => {
                try { pub.send(rccMsg, rinfo.port, rinfo.address); } catch {}
                const e = clients.get(key);
                if (e) e.lastSeen = Date.now();
            });
            sock.on('error', (err: Error) => {
                console.error(`[udp-proxy ${jobId}] downstream socket error for ${key}:`, err.message);
                try { sock.close(); } catch {}
                clients.delete(key);
            });
            entry = { sock, lastSeen: Date.now() };
            clients.set(key, entry);
        }
        entry.lastSeen = Date.now();
        try { entry.sock.send(msg, rccPort, '127.0.0.1'); } catch (e: any) {
            console.error(`[udp-proxy ${jobId}] send to RCC failed:`, e?.message ?? e);
        }
    });
    pub.on('error', (err: Error) => {
        console.error(`[udp-proxy ${jobId}] public socket error:`, err.message);
    });
    pub.bind(publicPort, '0.0.0.0', () => {
        console.log(`[udp-proxy ${jobId}] listening on 0.0.0.0:${publicPort} -> 127.0.0.1:${rccPort}`);
    });

    const sweeper = setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of clients) {
            if (now - entry.lastSeen > idleTimeoutMs) {
                try { entry.sock.close(); } catch {}
                clients.delete(key);
            }
        }
    }, 30_000);

    return {
        publicPort,
        rccPort,
        close: () => {
            try { clearInterval(sweeper); } catch {}
            for (const entry of clients.values()) {
                try { entry.sock.close(); } catch {}
            }
            clients.clear();
            try { pub.close(); } catch {}
            console.log(`[udp-proxy ${jobId}] closed`);
        },
    };
}

import getScripts from '../scripts';
const scripts = getScripts();

import axiosStatic from 'axios';
import { awaitResult, doesCallbackExist, getResult, resolutionMultiplier } from '../rendering';
import { addMessage } from '../discord';
const axiosClient = axiosStatic.create({
    headers: {
        'user-agent': 'GameServer/1.0',
    }
});

(async() => {
    let result = await axiosClient.get('http://ipv4.icanhazip.com');
    myIp = result.data;
    console.log('[info] server ip:',myIp);
})().catch(e => {
    console.error('[error] could not fetch ip:',e);
});

const maxRendersBeforeRestart = 100;
const rccSoapNamespace = 'http://zekoro.org/';

interface IQueueEntry {
    request: string;
    jobId: string;
    createdAt: number;
}

interface IRccConnection {
    close: () => void;
    port: number;
    id: string;
}

interface IGamePlayerEntry {

}

interface IUdpProxy {
    publicPort: number;
    rccPort: number;
    close: () => void;
}

interface IGameEntry {
    rccReference: IRccConnection|null;
    rccClosed: boolean;
    stdout: string;
    stderr: string;
    exitCode: number|string;

    createdAt: number;
    
    renderCount: number;
    runningGames: number;
    placeId: number;
    port: number;
    maxPlayerCount: number;
    players: IGamePlayerEntry[];
    serverId: string;
    udpProxy?: IUdpProxy | null;
    interval: {
        latest: any;
        onEnd: () => void;
    };
}

interface IExecutorStatus {
    games: IGameEntry[];
}
const maxJobQueueRunningCount = (() => {
    if (!dockerEnabled)
        return Math.max(1, Math.trunc(os.cpus().length/2));
    return Math.max(1, Math.trunc(os.cpus().length/2));
})();
console.log('[info] system thread count',maxJobQueueRunningCount);

const truncateForDiscordMessage = (msg: string) => {
    msg = msg.replace(/\*/g, '\\*').replace(/\_/g, '\\_').replace(/\~/g, '\\~').replace(/\`/g, '\\`');
    const maxLen = 500;
    if (msg.length < maxLen)
        return msg;
    return msg.substring(msg.length-maxLen) + '...';
}

/**
 * Handle incoming WS commands
 */
export default class CommandHandler extends StdExceptions {

    private static IDLE_KILL_MS = 15 * 1000;
    private static INITIAL_GRACE_MS = 30 * 1000;

    private executorStatus: IExecutorStatus = {
        games: [],
    }
    private reservedPorts: number[] = [];
    
    constructor() {
        super();
        this.onStartup();
    }

    private randomId(): string {
        // use UUID for consistency
        return uuid.v4();
    }

    private onStartup() {
        // On startup, we need to kill any running RCC instances - they're probably leftover from a server crash or something.
        try {
            const stopRequest = os.platform() === 'win32'
                ? cp.spawnSync('taskkill', ['/IM', 'RCCService.exe', '/F'])
                : cp.spawnSync('/usr/bin/sudo', [path.join(__dirname, '../../stop-all-rcc.sh')]);
            console.log('[info] result for stopping rcc',stopRequest.stdout.toString(),stopRequest.status, stopRequest.stderr.toString());
        }catch(e) {
            console.log('[error] error in OnStartup - could not shut down existing RCC instances (probably not fatal):',e);
        }
    }

    private async startRcc(game: IGameEntry): Promise<void> {
        if (game.rccReference || ( await this.isRccReady(rccPort))) {
            console.log('[info] rcc already running');
            if (!game.rccReference) {
                game.rccReference = {
                    close: () => {},
                    port: rccPort,
                    id: this.randomId(),
                }
            }
            return;
        }
        console.log('[info] looking for port...');
        // Skip already-reserved ports so concurrent jobs don't pick a booting port
        let portToRunOn = await getFreeRccPort(this.reservedPorts.slice());
        this.reservedPorts.push(portToRunOn);
        console.log('[info] found port for rcc!',portToRunOn,'reserved=',this.reservedPorts);
        
        let rcc: cp.ChildProcessWithoutNullStreams;
        const dockerPidFileLocation = path.join(__dirname, '../../rcccid-' + portToRunOn);
        let rccCid: string|undefined;
        
        if (!dockerEnabled) {
            const rccPath = conf.rcc || path.join(__dirname, 'C:\\Users\\Mark\\Desktop\\ch2\\economysimulator\\src\\services\\RCCService\\');
            const rccExecutable = path.join(rccPath, os.platform() === 'win32' ? 'RCCService.exe' : 'rcc');
            // 2020 needs classic settingsfile arguments
            rcc = cp.spawn(rccExecutable, ['-Console', '-verbose', '-settingsfile', 'Settings.json', '-port', portToRunOn.toString()], {
                cwd: rccPath,
                stdio: 'pipe',
            });
        }else{
            try { fs.unlinkSync(dockerPidFileLocation); }catch(e) {}
            rcc = cp.spawn('/usr/bin/sudo', [path.join(__dirname, '../../start-rcc.sh'), portToRunOn.toString()]);
        }
        game.rccClosed = false;

        // CPU priority throttling
        try {
            if (rcc.pid && typeof (os as any).setPriority === 'function') {
                (os as any).setPriority(rcc.pid, (os as any).constants?.priority?.PRIORITY_BELOW_NORMAL ?? 10);
            }
        } catch (e: any) {
            console.log('[warning] could not lower RCC priority:', e?.message ?? e);
        }

        rcc.on('message', (msg) => {
            console.log(msg);
        });
        rcc.stdout.on('data', function (data) {
            game.stdout += data.toString();
            if (!game.stdout.endsWith('\n')) {
                game.stdout += '\n';
            }
            console.log('stdout: ' + data.toString());
        });
        rcc.stderr.on('data', function (data) {
            game.stderr += data.toString();
            if (!game.stderr.endsWith('\n')) {
                game.stderr += '\n';
            }
            console.log('stderr: ' + data.toString());
        });
        rcc.stdout.resume();
        rcc.stderr.resume();
        rcc.on('exit', (code) => {
            this.reservedPorts = this.reservedPorts.filter(v => v !== portToRunOn);
            console.log('[info] rcc child process exited with code ', code);
            if (code !== 0 && code !== null) {
                const lastedMilliseconds = ((Date.now() - game.createdAt) / 1000).toFixed(2);
                const msg = `**RCC exited with code ${code}**\nSTDOUT=${truncateForDiscordMessage(game.stdout)}\nSTDERR=${truncateForDiscordMessage(game.stderr)}\nplaceId=${game.placeId}\nserverId=${game.serverId}\ndurationSeconds=${lastedMilliseconds}\nip=${myIp}`;
            }
            setTimeout(() => {
                if (!game.rccClosed) {
                    this.executorStatus.games.forEach(v => {
                        if (v.rccReference && game.rccReference && v.rccReference.id === game.rccReference.id) {
                            this.closeGame(v.serverId);
                        }
                    })
                    game.rccClosed = true;
                }
            }, 1000);
        });
        
        game.rccReference = {
            id: this.randomId(),
            port: portToRunOn,
            close: () => {
                try {
                    rcc.kill('SIGINT');
                    game.rccReference = null;
                } catch (e) { }
                if (dockerEnabled) {
                    let match = fs.readFileSync(dockerPidFileLocation).toString('utf-8').trim().match(/[a-z0-9]+/g);
                    if (!match) {
                        console.error('[warning] rcc id does not exist, container will not be deleted');
                        return;
                    }
                    rccCid = match[0];
                    console.log('[info] rcc running on docker container:',rccCid);
                    if (rccCid) {
                        try {
                            const rccStopPath = path.join(__dirname, '../../stop-rcc.sh');
                            console.log('trying to kill rcc...',rccStopPath,rccCid);
                            let proc = cp.spawn('/usr/bin/sudo',[rccStopPath, rccCid], { stdio: 'inherit' });
                            proc.on('exit', (c) => console.log('rcc killed with exit code',c));
                            console.log('rcc killed');
                        }catch(e) {
                            console.error('[error] could not kill rcc container',e);
                        }
                    }
                }
            }
        };

        console.log('[info] waiting for rcc...');
        try {
            await this.waitForRcc(game, portToRunOn);
        }catch(e) {
            if (game.rccReference) {
                game.rccReference.close();
            }
            game.rccReference = null;
            throw e
        }
        console.log('[info] RCC ok');
    }

    protected async isRccReady(port: number) {
        try {
            const result = await axiosClient.request({
                method: 'GET',
                url: 'http://127.0.0.1:' + port + '/',
                headers: {
                    'Content-Type': 'text/xml; charset=utf-8',
                },
                validateStatus: () => true,
                timeout: 1000,
            });
            await sleep(1500); 
            return true;
        } catch (e) {
            return false;
        }
    }

    protected async waitForRcc(game: IGameEntry, port: number) {
        let start = Date.now();
        do {
            let elapsedSeconds = (Date.now() - start) / 1000;
            if (elapsedSeconds > 10) {
                throw new Error('Waited over 10 seconds for rcc, give up');
            }
            if (game.rccClosed) {
                throw new Error('RCC was closed');
            }
            try {
                const result = await axiosClient.request({
                    method: 'GET',
                    url: 'http://127.0.0.1:' + port + '/',
                    headers: {
                        'Content-Type': 'text/xml; charset=utf-8',
                    },
                    validateStatus: () => true,
                    timeout: 1000,
                });
                await sleep(1500);
                console.log('[info] rcc ok');
                return
            } catch (e) {
                console.log('[info] rcc not ok', e.message);
                await sleep(250);
            }
        } while (true)
    }

    public async runJob(game: IGameEntry, job: IQueueEntry) {
        if (!game.rccReference) {
            throw new Error('RCC is not configured');
        }
        const result = await axiosClient.request({
            method: 'POST',
            url: 'http://127.0.0.1:' + game.rccReference.port + '/',
            headers: {
                'Content-Type': 'text/xml; charset=utf-8',
                'SOAPAction': rccSoapNamespace + 'OpenJobEx',
            },
            data: job.request,
            timeout: 2 * 60 * 1000,
        });
        console.log('[info] got rcc job', job.jobId);
    }

    public async status() {
        return {
            status: 'OK',
        }
    }

    private createSoapRequest(script: string, jobId: string): { request: string; jobId: string; createdAt: number; } {
        const scriptToSend = script.replace(/InsertJobIdHere/g, jobId);
        const xml = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <OpenJobEx xmlns="${rccSoapNamespace}">
        <job>
            <id>${jobId}</id>
            <category>0</category>
            <cores>1</cores>
            <expirationInSeconds>43200</expirationInSeconds>
        </job>
        <script>
            <name>GameStart</name>
            <script>
            <![CDATA[
            ${scriptToSend}
            ]]>
            </script>
        </script>
    </OpenJobEx>
  </soap:Body>
</soap:Envelope>`;
        return {
            request: xml,
            jobId,
            createdAt: Date.now(),
        }
    }

    private createShutdownRequest(jobId: string): { request: string; jobId: string; } {
        const xml = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <CloseJob xmlns="${rccSoapNamespace}" jobID="${jobId}">
        <jobID>${jobId}</jobID>
        <job>
            <id>${jobId}</id>
        </job>
    </CloseJob>
  </soap:Body>
</soap:Envelope>`;
        return {
            request: xml,
            jobId,
        }
    }

    public openJob(game: IGameEntry, timeout: number, port: number, jobRequest: { request: string; jobId: string; }): Promise<void> {
        if (!game.rccReference) {
            throw new Error('RCC is not configured');
        }
        let didTimeout = false;
        return new Promise((res, rej) => {
            const timeoutTimer = setTimeout(() => {
                didTimeout = true;
                rej(new Error('Request timeout'));
            }, timeout);

            const soapAction = jobRequest.request.includes('<CloseJob')
                ? rccSoapNamespace + 'CloseJob'
                : rccSoapNamespace + 'OpenJobEx';
            axiosClient.request({
                method: 'POST',
                url: 'http://127.0.0.1:' + port + '/',
                headers: {
                    'Content-Type': 'text/xml; charset=utf-8',
                    'SOAPAction': soapAction,
                },
                data: jobRequest.request,
                timeout: timeout,
            }).then(result => {
                if (didTimeout) return;
                clearTimeout(timeoutTimer);
                console.log('RPC Result:',result.data);
                res();
            }).catch(e => {
                if (didTimeout) return;
                clearTimeout(timeoutTimer);
                rej(e);
            })
        });
    }

    public getStatus() {
        const status = this.executorStatus.games.map(v => {
            return {
                id: v.serverId,
                placeId: v.placeId,
                playerCount: v.players.length,
                port: v.port,
                isFull: v.players.length >= v.maxPlayerCount,
            };
        });
        console.log('[info] GS status:',status);
        return {
            data: status,
        };
    }

    public createGameJsonScript(meta: {
        placeId: number,
        jobId: string,
        port: number,
        universeId?: number,
        creatorId?: number,
        creatorType?: number,
        placeVersion?: number,
        baseUrl?: string,
        machineAddress?: string,
        matchmakingContextId?: number,
        gameCode?: string,
        placeVisitAccessKey?: string,
    }): string {
        const baseUrl = (meta.baseUrl || conf.baseUrl).replace(/\/$/, '');
        const baseHost = baseUrl.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
        const machineAddress = meta.machineAddress || '127.0.0.1';
        const creatorTypeStr = meta.creatorType === 2 ? 'Group' : 'User';

        const descriptor = {
            Mode: 'GameServer',
            GameId: meta.jobId,
            Settings: {
                Type: 'Avatar',
                PlaceId: meta.placeId,
                SessionId: meta.jobId,
                GameId: meta.jobId,
                JobId: meta.jobId,
                MachineAddress: machineAddress,
                PreferredPort: 0,
                GsmInterval: 5,
                MaxPlayers: 30,
                MaxGameInstances: 51,
                PreferredPlayerCapacity: 30,
                DataCenterId: '69420',
                PlaceVisitAccessKey: meta.placeVisitAccessKey ?? '',
                UniverseId: meta.universeId ?? 0,
                PlaceFetchUrl: `${baseUrl}/asset/?id=${meta.placeId}`,
                MatchmakingContextId: meta.matchmakingContextId ?? 1,
                CreatorId: meta.creatorId ?? 1,
                CreatorType: creatorTypeStr,
                PlaceVersion: meta.placeVersion ?? 1,
                BaseUrl: baseHost,
                ApiKey: conf.authorization,
                AccessKey: conf.authorization,
                GameCode: meta.gameCode ?? '',
                script: "print('Initializing NetworkServer.')",
            },
            Arguments: {},
        };
        return JSON.stringify(descriptor);
    }

    public createGameScript(placeId: number, gameId: string, port: number): string {
        return scripts.gameServer
            .replace(/local port = 123/g, `local port = ${port}`)
            .replace(/local placeId = 123/g, `local placeId = ${placeId}`)
    }

    public async startGame(placeId: number, id: string, port: number, meta?: any) {
        if (this.executorStatus.games.length >= 5) {
            throw new Error('Already running max games');
        }
        console.log('[info] startGame called with', placeId, id, port, 'meta?', !!meta);
        const existingOnPort = this.executorStatus.games.find(v => v.port === port && v.serverId !== id);
        if (existingOnPort) {
            console.log('[warn] requested game port already in use; closing existing game first', {
                existingServerId: existingOnPort.serverId,
                requestedServerId: id,
                port,
            });
            await this.closeGame(existingOnPort.serverId);
            await sleep(500);
        }

        const game = {
            rccClosed: false,
            rccReference: null,
            createdAt: Date.now(),

            runningGames: 0,
            renderCount: 0,
            maxPlayerCount: 10,
            placeId: placeId,
            players: [],
            serverId: id,
            port: port,
            stdout: '',
            stderr: '',
            exitCode: '',
            interval: {
                onEnd: () => {
                    console.log('[info] server died or timed out');
                    this.closeGame(id);
                },
                latest: setInterval(() => {
                    this.isServerAlive(id).then(isAlive => {
                        if (isAlive) {
                            console.log('[info] server OK');
                        } else {
                            console.log('[info] server is not alive, killing it...');
                            const fetchedGame = this.executorStatus.games.find(v => v.serverId === id);
                            if (fetchedGame && fetchedGame.interval) {
                                fetchedGame.interval.onEnd();
                            }
                        }
                    });
                }, 30 * 1000),
            },
        } as IGameEntry;
        
        // CRITICAL: Push before spawn so it can be gracefully closed
        this.executorStatus.games.push(game);

        try {
            await this.startRcc(game);
            if (!game.rccReference) {
                throw new Error('No RCC Reference after calling startRcc');
            }

            const jsonScript = this.createGameJsonScript({
                placeId,
                jobId: id,
                port,
                universeId: meta?.universeId,
                creatorId: meta?.creatorId,
                creatorType: meta?.creatorType,
                placeVersion: meta?.placeVersion,
                matchmakingContextId: meta?.matchmakingContextId,
                gameCode: meta?.gameCode,
                placeVisitAccessKey: (
                    meta?.placeVisitAccessKey ??
                    meta?.placeVisitAccessKeyV2 ??
                    meta?.placeVisitKey ??
                    meta?.joinKey ??
                    meta?.ticket ??
                    ''
                ),
                machineAddress: meta?.gameServerIp,
                baseUrl: meta?.baseUrl,
            });

            console.log('[info] open job (json descriptor)...');
            const req = this.createSoapRequest(jsonScript, id);
            await this.openJob(game, 30 * 1000, game.rccReference.port, req);
            console.log('[info] job opened');
            await sleep(1500);

            // UDP proxy bridge for patched 2020 RCC
            try {
                let actualRccPort = await findRccGamePort(id, 20_000);
                if (!actualRccPort) {
                    actualRccPort = findNetworkServerPortInStdout(game.stdout);
                }
                if (actualRccPort && actualRccPort !== port) {
                    console.log(`[info] RCC bound NetworkServer to ${actualRccPort}; starting UDP proxy ${port} -> ${actualRccPort}`);
                    game.udpProxy = startUdpProxy(port, actualRccPort, id);
                } else if (actualRccPort) {
                    console.log(`[info] RCC bound directly to requested port ${port}; no proxy needed`);
                } else {
                    console.error(`[warn] could not determine RCC's bound NetworkServer port for job ${id}`);
                }
            } catch (proxyErr: any) {
                console.error('[warn] UDP proxy setup failed:', proxyErr?.message ?? proxyErr);
            }

            const initialized = await waitForGameInitialization(game, 45_000);
            if (!initialized) {
                throw new Error(`Timed out waiting for RCC game initialization for job ${id}`);
            }
            console.log('[info] game initialization confirmed', id);
        } catch (e) {
            await this.closeGame(id);
            throw e;
        }
        return {}
    }

    public async closeGame(serverId: string) {
        let game = this.executorStatus.games.find(v => v.serverId === serverId);
        if (!game) return;
        if (game.players.length > 0) {
            // todo: iterate over players and inform web that these people left the game?
        }
        if (!game.serverId) return;
        try {
            clearInterval(game.interval.latest);
        } catch (e) {
            console.error(e);
        }
        
        if (game.udpProxy) {
            try { game.udpProxy.close(); } catch (e: any) { console.error('[warn] udpProxy close failed:', e?.message ?? e); }
            game.udpProxy = null;
        }

        try {
            await axiosClient.post(conf.baseUrl + '/gs/delete', {
                serverId: game.serverId,
                authorization: conf.authorization,
            })
        } catch (e) {
            console.error('[error] could not close server (double)', e.message, e.response?.data);
        }
        try {
            if (game.rccReference) {
                await this.openJob(game, 10 * 1000, game.rccReference.port, this.createShutdownRequest(serverId));
            }
        }catch(e) {
            console.error('[error] could not request rcc to shut down. will ignore.',e.response, e.message);
        }
        
        this.executorStatus.games = this.executorStatus.games.filter(v => v.serverId !== serverId);
        console.log('[info] successfully shut down', serverId, 'there are now', this.executorStatus.games.length, 'game instances running');
        
        const gamesRunningOnThisRcc = this.executorStatus.games.filter(v => {
            if (v.rccReference && game && game.rccReference && v.rccReference.id === game.rccReference.id) {
                return true;
            }
            return false;
        });

        if (gamesRunningOnThisRcc.length === 0 && game.rccReference) {
            console.log('[info] There are no game servers left. RCC is being shut down.');
            game.rccReference.close();
        }
    }

    public async isServerAlive(serverId: string): Promise<boolean> {
        let status = this.executorStatus.games.find(v => v.serverId === serverId);
        if (!status) {
            return false;
        }
        try {
            const resp = await axiosClient.post<{ isAlive: boolean; updatedAt: string }>(conf.baseUrl + '/gs/activity', {
                serverId: status.serverId,
                authorization: conf.authorization,
            });
            return resp.data.isAlive;
        } catch (e) {
            console.error('[error] could not get gs activity for serverId', status.serverId, e);
            return false;
        }
    }

    public async checkServerFreshness(serverId: string): Promise<void> {
        const status = this.executorStatus.games.find(v => v.serverId === serverId);
        if (!status) return;
        const ageSinceSpawn = Date.now() - status.createdAt;
        if (ageSinceSpawn < CommandHandler.INITIAL_GRACE_MS) return;

        let payload: { isAlive: boolean; updatedAt: string };
        try {
            const resp = await axiosClient.post<{ isAlive: boolean; updatedAt: string }>(
                conf.baseUrl + '/gs/activity',
                { serverId: status.serverId, authorization: conf.authorization },
                { timeout: 5000 },
            );
            payload = resp.data;
        } catch (e: any) {
            console.error('[warn] /gs/activity poll failed for', status.serverId, e?.message ?? e);
            return; 
        }

        if (!payload.isAlive) {
            console.log('[info] server', serverId, 'is no longer registered on website, closing RCC');
            status.interval?.onEnd();
            return;
        }

        const updatedAtMs = new Date(payload.updatedAt).getTime();
        if (Number.isNaN(updatedAtMs)) return;
        const idleMs = Date.now() - updatedAtMs;
        if (idleMs > CommandHandler.IDLE_KILL_MS) {
            console.log('[info] server', serverId, 'has not pinged for',
                (idleMs / 1000).toFixed(1), 's (>', CommandHandler.IDLE_KILL_MS / 1000, 's), closing RCC');
            status.interval?.onEnd();
        }
    }

    public async shutdown(serverId: string): Promise<{}> {
        console.log('[info] call shutdown for', serverId);
        await this.closeGame(serverId);
        return {}
    }

    private JobQueue: IQueueEntry[] = [];
    private RunningJobIds: string[] = [];
    private JobQueueRunningCount = 0;
    private RenderRcc: IGameEntry[] = [];
    private StartingRenderRcc: Promise<IGameEntry>|null = null;
    
    public addToQueue(item: IQueueEntry): void {
        this.JobQueue.push(item);
        console.log('[info] addToQueue. queue length =', this.JobQueue.length, 'rcc runner count =', this.JobQueueRunningCount, 'rcc instance count =', this.RenderRcc.length);
        if (this.JobQueueRunningCount < maxJobQueueRunningCount) {
            console.log('[info] start job queue because it is not running');
            this.runJobQueue();
        }
    }

    private async GetRccForRender(): Promise<IGameEntry> {
        let applicable = this.RenderRcc.filter(v => !v.rccClosed && v.rccReference).sort((a,b) => {
            return a.runningGames > b.runningGames ? 1 : a.runningGames === b.runningGames ? (
                a.renderCount > b.renderCount ? 1 : a.renderCount === b.renderCount ? 0 : -1
            ) : -1;
        });
        if (applicable && applicable.length) {
            let i = 0;
            for (const rcc of applicable) {
                console.log('[info] picked RCC instance data: running =',rcc.runningGames, 'renders =',rcc.renderCount, 'created =',rcc.createdAt, 'idx =',i);
                i++;

                if (rcc.renderCount >= maxRendersBeforeRestart) {
                    console.log('[info] RCC picked has too many renders, requesting a shutdown',rcc.renderCount,'vs',maxRendersBeforeRestart);
                    await this.requestRccThumbnailerClose(rcc);
                }else{
                    return rcc;
                }
            }
        }
        console.log('[info] no applicable RCC instances for render, will create one');
        if (this.StartingRenderRcc) {
            console.log('[info] render RCC is already starting; waiting for it');
            return await this.StartingRenderRcc;
        }
        this.StartingRenderRcc = this.StartRenderRcc();
        try {
            return await this.StartingRenderRcc;
        } finally {
            this.StartingRenderRcc = null;
        }
    }

    private async StartRenderRcc(): Promise<IGameEntry> {
        const id = this.randomId();
        const port = 0;

        const game = {
            rccClosed: false,
            rccReference: null,
            createdAt: Date.now(),

            runningGames: 0,
            renderCount: 0,
            maxPlayerCount: 0,
            placeId: 0,
            players: [],
            serverId: id,
            port: port,
            stdout: '',
            stderr: '',
            exitCode: '',
            interval: {
                onEnd: () => {
                    console.log('[info] server died or timed out (render)');
                    this.closeGame(id);
                },
                latest: setInterval(() => {

                }, 30 * 1000),
            },
        } as IGameEntry;
        let start = Date.now();
        await this.startRcc(game);
        if (!game.rccReference) {
            console.error('undefined RCC reference');
            process.exit(1);
        }
        this.RenderRcc.push(game);
        console.log('[info] started a new RCC instance for renders. time =',(Date.now()-start),'ms');
        return game;
    }

    public removeFromRunningJobs(jobId: string): void {
        this.RunningJobIds = this.RunningJobIds.filter(v => v !== jobId);
    }

    private async runJobQueueTask(rcc: IGameEntry, job: IQueueEntry) {
        if (!rcc || !rcc.rccReference) {
            console.error('fatal','RCC reference is not available - it was probably closed', new Error().stack);
            process.exit(1);
        }
        const result = await axiosClient.request({
            method: 'POST',
            url: 'http://127.0.0.1:' + rcc.rccReference.port + '/',
            headers: {
                'Content-Type': 'text/xml; charset=utf-8',
                'SOAPAction': rccSoapNamespace + 'OpenJobEx',
            },
            data: job.request,
            timeout: 2 * 60 * 1000,
        });
        await awaitResult(job.jobId);
    }
    
    private async requestRccThumbnailerClose(rcc: IGameEntry) {
        if (rcc.rccReference && !rcc.rccClosed) {
            rcc.rccReference.close();
        }
        this.RenderRcc = this.RenderRcc.filter(v => v !== rcc);
    }

    public async runJobQueue() {
        this.JobQueueRunningCount++;
        try {
            while (true) {
                let item = this.JobQueue[0];
                if (!item) {
                    console.log('[info] runJobQueue empty, no more jobs left');
                    return
                }
                if (this.RunningJobIds.includes(item.jobId)) {
                    console.log('[info] this job is already running. will skip. id =',item.jobId);
                    continue;
                }
                this.JobQueue = this.JobQueue.filter(v => v.jobId !== item.jobId);
                this.RunningJobIds.push(item.jobId);
                let rcc: IGameEntry;
                try {
                    rcc = await this.GetRccForRender();
                } catch (e) {
                    console.error('[error] could not get RCC for render; will retry job shortly', item.jobId, e);
                    this.JobQueue = [item, ...this.JobQueue];
                    this.RunningJobIds = this.RunningJobIds.filter(v => v !== item.jobId);
                    await sleep(1000);
                    continue;
                }
                let msSinceCreation = Date.now() - item.createdAt;
                if (!doesCallbackExist(item.jobId)) {
                    if (msSinceCreation >= 60*1000) {
                        console.log('[warn] skipping job',item.jobId,'because a callback for it does not exist and it was created over 1m ago');
                        this.RunningJobIds = this.RunningJobIds.filter(v => v !== item.jobId);
                        continue;
                    }else{
                        console.log('[info] doesCallbackExist returned false, but job was created',msSinceCreation,'ms ago, so run it anyway');
                    }
                }
                console.log('[info] [jq] run', item.jobId);
                rcc.runningGames++;
                try {
                    await this.runJobQueueTask(rcc, item);
                    rcc.renderCount++;
                } catch (e) {
                    if (e && e.isAxiosError && !e.response) {
                        await this.requestRccThumbnailerClose(rcc);
                    }
                    if (this.RunningJobIds.includes(item.jobId)) {
                        this.JobQueue = [item, ...this.JobQueue];
                        this.RunningJobIds = this.RunningJobIds.filter(v => v !== item.jobId);
                    }
                    console.error('[error] [jq]', item.jobId, e);
                }finally{
                    rcc.runningGames--;
                }
                console.log('[info] [jq] task', item.jobId, 'finished');
            }
        } catch (e) {
            throw e;
        } finally {
            this.JobQueueRunningCount--;
        }
    }

    public async Cancel(jobId: string): Promise<null> {
        if (this.JobQueue.find(v => v.jobId === jobId)){
            this.JobQueue = this.JobQueue.filter(v => v.jobId !== jobId);
        }else{
            this.removeFromRunningJobs(jobId);
        }
        return null;
    }

    public async GenerateThumbnailAsset(assetId: number): Promise<string> {
        const job = this.createSoapRequest(
            scripts.assetThumbnail
                .replace(/\{1234\}/g, `{${assetId}}`)
                .replace(/_X_RES_/g, (420 * resolutionMultiplier.asset).toString())
                .replace(/_Y_RES_/g, (420 * resolutionMultiplier.asset).toString())
        , uuid.v4());
        this.addToQueue(job);
        return (await getResult(job.jobId, resolutionMultiplier.asset)).thumbnail;
    }

    private async GetTeeShirtThumb(assetId: number): Promise<Buffer> {
        const result = await axiosClient.get(`${conf.baseUrl}/asset/?id=${assetId}`, {
            responseType: 'arraybuffer',
            headers: {
                'bot-auth': conf.websiteBotAuth,
            }
        });
        return Buffer.from(result.data, 'binary');
    }
    
    private bgBuffer?: Buffer = undefined;

    public async GenerateThumbnailTeeShirt(assetId: number, contentId: number): Promise<string> {
        if (!this.bgBuffer) {
            this.bgBuffer = fs.readFileSync(path.join(__dirname, '../../TeeShirtTemplate.png'));
            console.log('[info] read teeShirtBgBuffer into memory. size =', this.bgBuffer.length, 'bytes');
        }
        const bg = await sharp(this.bgBuffer);
        const content = await this.GetTeeShirtThumb(contentId);
        const image = await sharp(content).resize(250, 250, {
            fit: 'contain',
        }).png().toBuffer();
        bg.composite([
            {
                top: 85,
                left: 85,
                input: image,
            }
        ]);
        const buff = await bg.png().toBuffer();
        return buff.toString('base64');
    }

    public async GenerateThumbnailMesh(assetId: number): Promise<string> {
        const job = this.createSoapRequest(
            scripts.meshThumbnail
                .replace(/\{1234\}/g, `{${assetId}}`)
                .replace(/_X_RES_/g, (420 * resolutionMultiplier.asset).toString())
                .replace(/_Y_RES_/g, (420 * resolutionMultiplier.asset).toString())
        , uuid.v4());
        this.addToQueue(job);
        return (await getResult(job.jobId, resolutionMultiplier.asset)).thumbnail;
    }

    public async GenerateThumbnailHead(assetId: number): Promise<string> {
        const job = this.createSoapRequest(
            scripts.headThumbnail
                .replace(/\{1234\}/g, `{${assetId}}`)
                .replace(/_X_RES_/g, (420 * resolutionMultiplier.asset).toString())
                .replace(/_Y_RES_/g, (420 * resolutionMultiplier.asset).toString())
        , uuid.v4());
        this.addToQueue(job);
        return (await getResult(job.jobId, resolutionMultiplier.asset)).thumbnail;
    }


    public async GenerateThumbnailGame(assetId: number, x = 640, y = 360): Promise<string> {
        const job = this.createSoapRequest(
            scripts.gameThumbnail
                .replace(/\{1234\}/g, `{${assetId}}`)
                .replace(/_X_RES_/g, (x * resolutionMultiplier.game).toString())
                .replace(/_Y_RES_/g, (y * resolutionMultiplier.game).toString())
        , uuid.v4());
        this.addToQueue(job);
        return (await getResult(job.jobId, resolutionMultiplier.game)).thumbnail;
    }

    /**
     * Generate a thumbnail for a texture (such as a Decal or Texture)
     * @param assetId 
     * @returns 
     */
    public async GenerateThumbnailTexture(assetId: number, assetTypeId: number): Promise<string> {
        const jobRequest = this.createSoapRequest(
            scripts.imageTexture
                .replace(/65789275746246/g, assetId.toString())
                .replace(/358843/g, assetTypeId.toString())
        , uuid.v4())
        this.addToQueue(jobRequest);
        return (await getResult(jobRequest.jobId, 1)).thumbnail;
    }

    /**
     * Generate a user avatar headshot
     * @param user 
     */
    public async GenerateThumbnailHeadshot(user: models.AvatarRenderRequest): Promise<string> {
        console.log(`[info] thumbnail requested`, user);
        const jobRequest = this.createSoapRequest(
            scripts.playerHeadshot
                .replace(/65789275746246/g, user.userId.toString())
                .replace(/JSON_AVATAR/g, JSON.stringify(user).replace(`'`, `\\'`))
                .replace(/_X_RES_/g, (420 * resolutionMultiplier.userHeadshot).toString())
                .replace(/_Y_RES_/g, (420 * resolutionMultiplier.userHeadshot).toString())
        , uuid.v4());
        this.addToQueue(jobRequest);
        const result = await getResult(jobRequest.jobId, resolutionMultiplier.userHeadshot);
        return result.thumbnail;
    }

    /**
     * Generate a user avatar thumbnail
     * @param user 
     */
    public async GenerateThumbnail(user: models.AvatarRenderRequest): Promise<string> {
        console.log(`[info] thumbnail requested`, user);
        const jobRequest = this.createSoapRequest(
            scripts.playerThumbnail
                .replace(/65789275746246/g, user.userId.toString())
                .replace(/JSON_AVATAR/g, JSON.stringify(user).replace(`'`, `\\'`))
                .replace(/_X_RES_/g, (420 * resolutionMultiplier.userThumbnail).toString())
                .replace(/_Y_RES_/g, (420 * resolutionMultiplier.userThumbnail).toString())
        , uuid.v4());
        this.addToQueue(jobRequest);
        const result = await getResult(jobRequest.jobId, resolutionMultiplier.userThumbnail);
        return result.thumbnail;
    }

    private async ConvertGeneric(mode: string, base64EncodedFile: string): Promise<string> {
        if (mode !== "convertgame" && mode !== "converthat")
            throw new Error("Bad mode");

        if (dockerEnabled) {
            const scriptPath = path.join(__dirname, '../../start-place-convert.sh');
            const dirPath = path.join(__dirname, '../../place-conversion-data');
            if (!fs.existsSync(dirPath)) {
                await fs.promises.mkdir(dirPath);
            }
            for (const file of await fs.promises.readdir(dirPath)) {
                fs.rmSync(dirPath + '/' + file);
            }
            const inLocation = path.join(dirPath, './in.rbxl');
            const outLocation = path.join(dirPath, './out.rbxl');

            await fs.promises.writeFile(inLocation, Buffer.from(base64EncodedFile, 'base64'));
            return new Promise((res, rej) => {
                let exec = cp.spawn('/usr/bin/sudo', [scriptPath, mode], {
                    stdio: 'inherit',
                });
                exec.on('message', (msg) => {
                    console.log('[PlaceConvert]',msg);
                })

                exec.on('exit', (code) => {
                    if (code === 0) {
                        fs.readFile(outLocation, (err, data) => {
                            if (err) {
                                return rej(err);
                            }
                            fs.rmSync(inLocation);
                            fs.rmSync(outLocation);
                            res(data.toString('base64'));
                        });
                    }else{
                        rej(new Error('Failed with exit code ' + code))
                    }
                })
            });
        } else {
            const p = path.join(__dirname, '../../tmp_place_file.rbxl');
            const out = path.join(__dirname, '../../tmp_place_file_out.rbxl');
            try { fs.unlinkSync(p); } catch (e) { }
            try { fs.unlinkSync(out); } catch (e) { }
            await fs.promises.writeFile(p, Buffer.from(base64EncodedFile, 'base64'));
            const cmd = `./RobloxPlaceConverter.exe ${mode === "convertgame" ? "game" : "hat"} "${out}" "${p}"`;
            return new Promise((res, rej) => {
                cp.exec(cmd, (err) => {
                    if (err) {
                        return rej(err);
                    }
                    fs.readFile(out, (err, data) => {
                        if (err) {
                            return rej(err);
                        }
                        res(data.toString('base64'));
                    });
                })
            });
        }
    }

    public async ConvertRobloxPlace(placeBase64Encoded: string): Promise<string> {
        return await this.ConvertGeneric('convertgame', placeBase64Encoded);
    }

    public async ConvertHat(hatBase64Encoded: string): Promise<string> {
        return await this.ConvertGeneric('converthat', hatBase64Encoded);
    }
}