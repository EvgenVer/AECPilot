// Task T131: the far machine of the live SSH specs. A real SSH server (the `ssh2` package) on
// 127.0.0.1 with a key made for this run; the app goes to it with the system's own `ssh`. Windows
// ships no SSH server by default and this machine has none, so what its shell does with a command
// is repeated here: `cmd.exe /c "<command>"` or `powershell -c "<command>"`, in the home folder.
// The owner's `~/.ssh` is neither read nor written: the client gets its own config file
// (`AEC_SSH_CONFIG`).

import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { connect, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import ssh2, { type Connection } from 'ssh2'

export interface TestSshServer {
  /** The alias to type into the connection form. */
  host: string
  /** `AEC_SSH_CONFIG` of the client. */
  configFile: string
  /** The home folder of the far machine (`AEC_SERVER_DOOR_HOME` of the server). */
  home: string
  /** Which shell the far machine gives a login. */
  shell: 'cmd' | 'powershell'
  /** Every command a client ran, in order. */
  commands: string[]
  /** Commands that have not ended. */
  running(): number
  /** Cuts every connection, as a lost network does. */
  dropAll(): void
  close(): Promise<void>
}

export async function startSshServer(): Promise<TestSshServer> {
  const dir = mkdtempSync(join(tmpdir(), 'aecpilot-e2e-ssh-'))
  const home = join(dir, 'home')
  mkdirSync(home)
  const hostKey = ssh2.utils.generateKeyPairSync('ed25519')
  const userKey = ssh2.utils.generateKeyPairSync('ed25519')
  const keyFile = join(dir, 'id_test')
  writeFileSync(keyFile, userKey.private)
  const allowed = ssh2.utils.parseKey(userKey.public)
  if (allowed instanceof Error) throw allowed
  const allowedKey = Array.isArray(allowed) ? allowed[0] : allowed

  const clients = new Set<Connection>()
  const sockets = new Set<Socket>()
  const children = new Set<ChildProcess>()
  const commands: string[] = []
  const state: TestSshServer = {
    host: 'aec-test-server',
    configFile: join(dir, 'config'),
    home,
    shell: 'cmd',
    commands,
    running: () => children.size,
    dropAll: () => {
      for (const client of clients) client.end()
      for (const socket of sockets) socket.destroy()
    },
    close: async () => {
      state.dropAll()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      for (const child of children) child.kill()
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
    }
  }

  const server = new ssh2.Server({ hostKeys: [hostKey.private] }, (client) => {
    clients.add(client)
    client.on('close', () => clients.delete(client))
    client.on('error', () => undefined)
    client.on('authentication', (ctx) => {
      if (ctx.method !== 'publickey' || !ctx.key.data.equals(allowedKey.getPublicSSH())) {
        ctx.reject(['publickey'])
        return
      }
      if (
        ctx.signature &&
        ctx.blob &&
        allowedKey.verify(ctx.blob, ctx.signature, ctx.hashAlgo) !== true
      ) {
        ctx.reject()
        return
      }
      ctx.accept()
    })
    client.on('session', (acceptSession) => {
      acceptSession().on('exec', (accept, _reject, { command }) => {
        commands.push(command)
        const [file, args] =
          state.shell === 'cmd'
            ? ['cmd.exe', ['/c', `"${command}"`]]
            : ['powershell.exe', ['-NoProfile', '-c', `"${command.replace(/"/g, '\\"')}"`]]
        const child = spawn(file, args, {
          cwd: home,
          windowsVerbatimArguments: true,
          windowsHide: true
        })
        children.add(child)
        const channel = accept()
        channel.on('error', () => undefined)
        channel.pipe(child.stdin)
        // The connection is gone: the command sees the end of its input, as under a real server.
        channel.on('close', () => child.stdin.end())
        child.stdin.on('error', () => undefined)
        child.stdout.pipe(channel, { end: false })
        child.stderr.pipe(channel.stderr, { end: false })
        child.on('close', (code) => {
          children.delete(child)
          try {
            channel.exit(code ?? 1)
            channel.end()
          } catch {
            // the connection went first
          }
        })
      })
    })
    client.on('tcpip', (accept, reject, info) => {
      const socket = connect({ host: info.destIP, port: info.destPort })
      sockets.add(socket)
      socket.once('error', () => reject())
      socket.once('connect', () => {
        const channel = accept()
        channel.on('error', () => socket.destroy())
        socket.on('error', () => channel.end())
        socket.pipe(channel).pipe(socket)
      })
      socket.once('close', () => sockets.delete(socket))
    })
  })
  const port = await new Promise<number>((resolve, reject) => {
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port))
  })

  const slashed = (path: string): string => `"${path.replace(/\\/g, '/')}"`
  writeFileSync(
    state.configFile,
    [
      `Host ${state.host}`,
      '  HostName 127.0.0.1',
      `  Port ${port}`,
      '  User e2e',
      `  IdentityFile ${slashed(keyFile)}`,
      '  IdentitiesOnly yes',
      `  UserKnownHostsFile ${slashed(join(dir, 'known_hosts'))}`,
      ''
    ].join('\n')
  )
  return state
}
