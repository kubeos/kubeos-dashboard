/**
 * KubeOS notifications page: the administrator's address and the SMTP relay that
 * delivers alerts from this node.
 *
 * WHY: the installer asks for an administrator address, and an address alone cannot
 * send mail. This page is where both halves live: who to alert, and the relay that
 * carries the message. It is deliberately not an account - the address is never
 * verified, never sent to us or a third party, and is stored locally in
 * /etc/kubeos/admin-email.
 *
 * WHY IT GOES THROUGH kubeos-console.service: the settings live on the node
 * (/etc/kubeos/smtp.conf, /etc/msmtprc, both 0600) and the test message is sent by
 * msmtp on the node. No button here creates a Pod (standing rule 2026-11-12).
 *
 * WHAT IT DOES NOT DO: it does not store the password anywhere the browser can read
 * it back - the page only ever learns whether one is set.
 */
import { registerRoute, registerSidebarEntry } from '@kinvolk/headlamp-plugin/lib';
import { SectionBox } from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import React from 'react';

import { ConsoleConfig, consoleConfig, consoleFetch, consoleJson } from './consoleapi';

const LIME = '#c4ff2e';
const RED = '#ff8080';
const AMBER = '#ffc857';
const DIM = '#9aa596';

interface SmtpSettings {
  host: string;
  port: string;
  user: string;
  from: string;
  tls: string;
  password_set: boolean;
}

interface Settings {
  admin_email: string;
  smtp: SmtpSettings;
  msmtp: boolean;
}

function KubeosNotificationsPage() {
  const [config, setConfig] = React.useState<ConsoleConfig | null>(null);
  const [settings, setSettings] = React.useState<Settings | null>(null);
  const [email, setEmail] = React.useState('');
  const [host, setHost] = React.useState('');
  const [port, setPort] = React.useState('587');
  const [user, setUser] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [from, setFrom] = React.useState('');
  const [tls, setTls] = React.useState('starttls');
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const cfg = await consoleConfig();
      setConfig(cfg);
      const data = await consoleJson<Settings>(await consoleFetch(cfg, '/notifications'));
      setSettings(data);
      setEmail(data.admin_email);
      setHost(data.smtp.host);
      setPort(data.smtp.port || '587');
      setUser(data.smtp.user);
      setFrom(data.smtp.from);
      setTls(data.smtp.tls || 'starttls');
      setError(null);
    } catch (reason: any) {
      setError(String(reason?.message ?? reason));
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (!config) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await consoleJson(
        await consoleFetch(config, '/notifications', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            admin_email: email.trim(),
            smtp: {
              host: host.trim(),
              port: port.trim() || '587',
              user: user.trim(),
              from: from.trim(),
              tls,
              // an empty box means "keep the stored password"
              password: password ? password : undefined,
            },
          }),
        })
      );
      setPassword('');
      setNotice('Saved.');
      await load();
    } catch (reason: any) {
      setError(String(reason?.message ?? reason));
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    if (!config) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const answer = await consoleJson<{ detail?: string }>(
        await consoleFetch(config, '/notifications/test', { method: 'POST' })
      );
      setNotice(answer.detail ?? 'Test message sent.');
    } catch (reason: any) {
      setError(String(reason?.message ?? reason));
    } finally {
      setBusy(false);
    }
  };

  const smtpConfigured = Boolean(settings?.smtp.host);

  return (
    <Box sx={{ padding: '1rem' }}>
      <SectionBox title="Notifications">
        <Typography variant="body2" sx={{ color: DIM, marginBottom: '1rem' }}>
          The administrator address is where this node sends its own alerts. It is stored
          locally, never verified, and never sent anywhere except the SMTP relay you
          configure below.
        </Typography>

        {error && (
          <Box sx={{ border: `1px solid ${RED}`, borderRadius: 1, padding: '0.6rem', marginBottom: '1rem' }}>
            <Typography variant="body2" sx={{ color: RED }}>{error}</Typography>
          </Box>
        )}
        {notice && (
          <Box sx={{ border: `1px solid ${LIME}`, borderRadius: 1, padding: '0.6rem', marginBottom: '1rem' }}>
            <Typography variant="body2" sx={{ color: LIME }}>{notice}</Typography>
          </Box>
        )}
        {settings && !smtpConfigured && (
          <Box sx={{ border: `1px solid ${AMBER}`, borderRadius: 1, padding: '0.6rem', marginBottom: '1rem' }}>
            <Typography variant="body2" sx={{ color: AMBER }}>
              Emails can't be delivered until an SMTP server is set up.
            </Typography>
          </Box>
        )}
        {settings && !settings.msmtp && (
          <Box sx={{ border: `1px solid ${AMBER}`, borderRadius: 1, padding: '0.6rem', marginBottom: '1rem' }}>
            <Typography variant="body2" sx={{ color: AMBER }}>
              msmtp is not installed on this node, so nothing can be sent even with a relay
              configured.
            </Typography>
          </Box>
        )}

        <Typography variant="subtitle2" sx={{ color: LIME, marginTop: '0.5rem' }}>
          Administrator address
        </Typography>
        <TextField
          fullWidth
          size="small"
          label="Send alerts to"
          value={email}
          onChange={event => setEmail(event.target.value)}
          placeholder="admin@example.com"
          sx={{ marginTop: '0.4rem', marginBottom: '1rem' }}
        />

        <Typography variant="subtitle2" sx={{ color: LIME }}>
          SMTP relay
        </Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '0.6rem', marginTop: '0.4rem' }}>
          <TextField size="small" label="Host" value={host} onChange={e => setHost(e.target.value)} placeholder="smtp.example.com" />
          <TextField size="small" label="Port" value={port} onChange={e => setPort(e.target.value)} />
          <TextField select size="small" label="TLS" value={tls} onChange={e => setTls(e.target.value)}>
            <MenuItem value="starttls">STARTTLS</MenuItem>
            <MenuItem value="tls">TLS</MenuItem>
            <MenuItem value="none">None</MenuItem>
          </TextField>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem', marginTop: '0.6rem' }}>
          <TextField size="small" label="Username" value={user} onChange={e => setUser(e.target.value)} />
          <TextField
            size="small"
            type="password"
            label={settings?.smtp.password_set ? 'Password (stored - leave empty to keep)' : 'Password'}
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
        </Box>
        <TextField
          fullWidth
          size="small"
          label="From address (optional)"
          value={from}
          onChange={e => setFrom(e.target.value)}
          placeholder="kubeos@this-node"
          sx={{ marginTop: '0.6rem' }}
        />

        <Box sx={{ display: 'flex', gap: '0.6rem', marginTop: '1.2rem' }}>
          <Button variant="contained" disabled={busy} onClick={save}>
            Save
          </Button>
          <Button variant="outlined" disabled={busy || !smtpConfigured} onClick={sendTest}>
            Send test email
          </Button>
        </Box>

        <Typography variant="caption" sx={{ color: DIM, display: 'block', marginTop: '1rem' }}>
          The SMTP password is written to /etc/kubeos/smtp.conf and /etc/msmtprc, both
          readable by root only, and is never sent back to this page.
        </Typography>
      </SectionBox>
    </Box>
  );
}

registerSidebarEntry({
  parent: null,
  name: 'kubeos-notifications',
  label: 'Notifications',
  url: '/kubeos-notifications',
  icon: 'mdi:email-outline',
});

registerRoute({
  path: '/kubeos-notifications',
  sidebar: 'kubeos-notifications',
  name: 'kubeos-notifications',
  exact: true,
  component: KubeosNotificationsPage,
});
