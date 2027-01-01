//! Cross-platform POSIX PTY / Windows ConPTY session manager (`portable-pty`).
//!
//! Shared identically by BOTH:
//! - Native WebSocket terminal (`GET /api/v1/node/shell`, binary `NXSH` v1 framing)
//! - Pure-Rust SSH-2 interactive shell (`russh` `shell_request`, `ops-ssh`)
//!
//! Guarantees deterministic child process termination and PTY cleanup on disconnect or drop.

use anyhow::{Context, Result};
use bytes::Bytes;
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use tokio::sync::{mpsc, watch};

/// Active interactive PTY/ConPTY session with zero-copy `Bytes` output channel.
pub struct RemotePtySession {
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    child: Arc<Mutex<Box<dyn portable_pty::Child + Send + Sync>>>,
    pub output_rx: mpsc::Receiver<Bytes>,
    pub exit_rx: watch::Receiver<Option<i32>>,
}

impl RemotePtySession {
    /// Spawn an interactive shell (or explicit program/args) attached to a native OS PTY/ConPTY.
    pub fn spawn(
        program: Option<&str>,
        args: &[String],
        cwd: Option<&str>,
        env: &BTreeMap<String, String>,
        cols: u16,
        rows: u16,
    ) -> Result<Self> {
        let pty_system = native_pty_system();
        let size = PtySize {
            rows: rows.max(4),
            cols: cols.max(16),
            pixel_width: 0,
            pixel_height: 0,
        };
        let pair = pty_system
            .openpty(size)
            .context("Failed opening native OS PTY/ConPTY")?;

        let (default_prog, default_args) = super::default_os_shell();
        let prog = program
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&default_prog);
        let mut cmd = CommandBuilder::new(prog);
        if program.is_some() {
            for a in args {
                cmd.arg(a);
            }
        } else {
            for a in &default_args {
                cmd.arg(a);
            }
        }
        if let Some(dir) = cwd.map(str::trim).filter(|s| !s.is_empty()) {
            cmd.cwd(dir);
        }
        cmd.env("TERM", "xterm-256color");
        for (k, v) in env {
            cmd.env(k, v);
        }

        let child = pair
            .slave
            .spawn_command(cmd)
            .with_context(|| format!("Failed spawning PTY shell '{}'", prog))?;
        // Drop slave handle immediately so EOF propagates cleanly when child exits!
        drop(pair.slave);

        let mut reader = pair
            .master
            .try_clone_reader()
            .context("Failed cloning PTY reader")?;
        let writer = pair
            .master
            .take_writer()
            .context("Failed taking PTY writer")?;

        let child_arc: Arc<Mutex<Box<dyn portable_pty::Child + Send + Sync>>> =
            Arc::new(Mutex::new(child));
        let child_for_wait = child_arc.clone();

        let (output_tx, output_rx) = mpsc::channel::<Bytes>(128);
        let (exit_tx, exit_rx) = watch::channel::<Option<i32>>(None);

        // Dedicated blocking reader thread (exits cleanly on PTY EOF / child exit)
        std::thread::Builder::new()
            .name("nexus-pty-reader".to_string())
            .spawn(move || {
                let mut buf = vec![0u8; 8192];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) => {
                            let chunk = Bytes::copy_from_slice(&buf[..n]);
                            if output_tx.blocking_send(chunk).is_err() {
                                break;
                            }
                        }
                        Err(_) => break,
                    }
                }
                let exit_code = if let Ok(mut c) = child_for_wait.lock() {
                    c.wait()
                        .ok()
                        .map(|st| st.exit_code() as i32)
                        .unwrap_or(0)
                } else {
                    0
                };
                let _ = exit_tx.send(Some(exit_code));
            })
            .context("Failed spawning PTY reader thread")?;

        Ok(Self {
            master: Mutex::new(pair.master),
            writer: Mutex::new(writer),
            child: child_arc,
            output_rx,
            exit_rx,
        })
    }

    /// Write raw stdin bytes to the PTY/ConPTY.
    pub fn write_input(&self, data: &[u8]) -> Result<()> {
        let mut w = self
            .writer
            .lock()
            .map_err(|_| anyhow::anyhow!("PTY writer lock poisoned"))?;
        w.write_all(data)?;
        w.flush()?;
        Ok(())
    }

    /// Dynamically resize the PTY/ConPTY window.
    pub fn resize(&self, cols: u16, rows: u16) -> Result<()> {
        let m = self
            .master
            .lock()
            .map_err(|_| anyhow::anyhow!("PTY master lock poisoned"))?;
        m.resize(PtySize {
            rows: rows.max(4),
            cols: cols.max(16),
            pixel_width: 0,
            pixel_height: 0,
        })
        .context("Failed resizing PTY")
    }

    /// Deterministically kill the child process if still running.
    pub fn kill(&self) {
        if let Ok(mut c) = self.child.lock() {
            let _ = c.kill();
        }
    }
}

impl Drop for RemotePtySession {
    fn drop(&mut self) {
        self.kill();
    }
}
