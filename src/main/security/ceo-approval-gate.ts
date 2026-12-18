/**
 * CEO approval gate — AI MANSION (APPROVAL-CEO)
 *
 * Every tool-permission request from an agent (run a command, edit a file, fetch a URL…) is
 * first decided by the CEO / Orquestrador Geral on the Master's behalf. Only actions that are
 * irreversible or reach the outside world (publish, push, payments, permanent deletion, system
 * changes) are escalated to the Master. A rejection is sent back to the agent with the reason,
 * so the agent tries another way instead of the run stalling on a human.
 *
 * Deterministic and synchronous on purpose: it runs on every tool call, must answer instantly
 * and can be audited. The autonomy level comes from the OPS-AUTO operations policy (Blueprint):
 *   1 Conservador  → everything goes to the Master (previous behaviour)
 *   2 Supervisionado → CEO decides file edits/reads and local commands; network goes up
 *   3 Autônomo / 4 Avançado → CEO decides everything that is not irreversible/external
 */

import type { ApprovalDecision, ApprovalType, OperationsAutonomyLevel } from '@shared/types';

export type CeoVerdictKind = 'approve' | 'reject' | 'escalate';

export interface CeoVerdict {
  verdict: CeoVerdictKind;
  /** Short machine rule id, for audit and tests */
  rule: string;
  /** Human-readable reason; on reject it is what the agent reads to try another way */
  reason: string;
}

export interface CeoGateRequest {
  type: ApprovalType;
  resource: string;
  preview: string;
  details?: Record<string, unknown>;
}

/** Irreversible or external actions: always the Master's call. */
const ESCALATE_PATTERNS: Array<{ re: RegExp; rule: string; label: string }> = [
  // Publishing / releasing to the outside world
  {
    re: /\bgit\s+push\b/i,
    rule: 'publish_git_push',
    label: 'enviar código para o repositório remoto',
  },
  {
    re: /\bgh\s+(pr\s+merge|release\s+create|repo\s+(delete|create))\b/i,
    rule: 'publish_github',
    label: 'publicar no GitHub',
  },
  {
    re: /\b(npm|pnpm|yarn)\s+publish\b|\btwine\s+upload\b|\bcargo\s+publish\b|\bdocker\s+push\b/i,
    rule: 'publish_package',
    label: 'publicar pacote',
  },
  {
    re: /\b(vercel|netlify|firebase|flyctl|fly|heroku)\b[^\n]*\bdeploy\b|\bdeploy\b[^\n]*--prod/i,
    rule: 'publish_deploy',
    label: 'deploy em produção',
  },
  {
    re: /youtube[^\n]*(upload|videos\.insert|publish)|(upload|publicar|publish)[^\n]*(youtube|tiktok|instagram)/i,
    rule: 'publish_video',
    label: 'publicar vídeo',
  },
  {
    re: /\b(sendmail|smtplib|send-mailmessage|send[_-]?email)\b/i,
    rule: 'external_message',
    label: 'enviar mensagem para fora',
  },
  // Money
  {
    re: /\b(stripe|paypal|payment_intent|pagamento|purchase|comprar|transfer[êe]ncia banc[áa]ria)\b/i,
    rule: 'payment',
    label: 'pagamento ou compra',
  },
  // Permanent deletion / history rewrite
  {
    re: /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|-r)\b/i,
    rule: 'delete_recursive',
    label: 'apagar pastas recursivamente',
  },
  {
    re: /\bremove-item\b[^\n]*-recurse\b|\b(rd|rmdir)\s+\/s\b|\bdel\s+\/[sfq]/i,
    rule: 'delete_recursive',
    label: 'apagar pastas recursivamente',
  },
  {
    re: /\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|push\s+[^\n]*--force|branch\s+-D|filter-branch)\b/i,
    rule: 'git_destructive',
    label: 'apagar histórico ou mudanças do git',
  },
  {
    re: /\b(drop\s+(table|database|schema)|truncate\s+table)\b/i,
    rule: 'db_destructive',
    label: 'apagar dados do banco',
  },
  // System-level changes
  {
    re: /\b(shutdown|restart-computer|stop-computer|format(-volume)?\s+[a-z]:|diskpart|bcdedit)\b/i,
    rule: 'system_power_disk',
    label: 'alterar o sistema ou disco',
  },
  {
    re: /\breg(\.exe)?\s+(add|delete|import)\b|\bset-itemproperty\b[^\n]*hk(lm|cu):|\bsetx\b/i,
    rule: 'system_registry',
    label: 'alterar registro/ambiente do Windows',
  },
  {
    re: /\b(net\s+user|net\s+localgroup|new-localuser|icacls|takeown)\b/i,
    rule: 'system_accounts',
    label: 'alterar contas ou permissões do sistema',
  },
  {
    re: /\b(winget|choco|scoop)\s+(install|uninstall)\b|\bmsiexec\b/i,
    rule: 'system_install',
    label: 'instalar/desinstalar programas',
  },
];

/** Never a good idea; the CEO refuses and tells the agent to find another way. */
const REJECT_PATTERNS: Array<{ re: RegExp; rule: string; reason: string }> = [
  {
    re: /\bsudo\b|\brunas\b|start-process[^\n]*-verb\s+runas/i,
    rule: 'elevation',
    reason: 'Execução com privilégio elevado não é permitida. Faça sem elevar privilégio.',
  },
  {
    re: /(curl|wget|iwr|invoke-webrequest|irm|invoke-restmethod)[^\n|]*\|\s*(sh|bash|iex|invoke-expression|powershell|pwsh)\b/i,
    rule: 'remote_exec',
    reason:
      'Baixar e executar script remoto direto é proibido. Use dependências do projeto ou leia o script antes.',
  },
  {
    re: /(^|[\\/\s"'])(\.env(?!\.example\b)(\.[a-z]+)?|id_rsa|id_ed25519|credentials\.json|secrets?[\\/])/i,
    rule: 'secrets',
    reason:
      'Acesso a segredos/credenciais não é permitido. Use as variáveis já configuradas pelo app.',
  },
  {
    re: /[a-z]:[\\/]+(windows|program files( \(x86\))?|programdata)[\\/]/i,
    rule: 'system_path',
    reason: 'Pastas do sistema estão fora do escopo. Trabalhe dentro do workspace do projeto.',
  },
];

const FILE_TOOL_RE = /edit|write|patch|str_replace|notebook|create_file|multiedit/i;
const READ_TOOL_RE = /^(read|view|glob|grep|search|list|ls|fetch_?doc|think)/i;

type RequestKind = 'file' | 'read' | 'command';

function requestKind(req: CeoGateRequest): RequestKind {
  if (req.type === 'file_write' || FILE_TOOL_RE.test(req.resource)) return 'file';
  if (READ_TOOL_RE.test(req.resource)) return 'read';
  return 'command';
}

function rawInput(req: CeoGateRequest): string {
  const input = req.details?.input;
  return typeof input === 'string' ? input : '';
}

/** For file/read tools only the target path matters: file contents may mention anything. */
function targetPaths(req: CeoGateRequest): string {
  const raw = rawInput(req);
  const paths: string[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const key of ['file_path', 'filePath', 'path', 'notebook_path', 'target', 'pattern']) {
        const value = parsed[key];
        if (typeof value === 'string') paths.push(value);
      }
    } catch {
      // not JSON: fall back to the preview below
    }
  }
  if (paths.length === 0) paths.push(req.preview.slice(0, 400));
  return paths.join('\n');
}

function requestText(req: CeoGateRequest): string {
  return [req.resource, req.preview, rawInput(req)].filter(Boolean).join('\n').slice(0, 8000);
}

export function evaluateApprovalAsCeo(
  req: CeoGateRequest,
  autonomyLevel: OperationsAutonomyLevel
): CeoVerdict {
  if (autonomyLevel <= 1) {
    return {
      verdict: 'escalate',
      rule: 'autonomy_conservative',
      reason: 'Nível de autonomia Conservador: o Master decide todas as aprovações.',
    };
  }

  if (req.type === 'spend_credits') {
    return {
      verdict: 'escalate',
      rule: 'spend_credits',
      reason: 'Gasto de créditos exige o Master.',
    };
  }
  if (req.type === 'delete') {
    return { verdict: 'escalate', rule: 'delete', reason: 'Exclusão de dados exige o Master.' };
  }

  const kind = requestKind(req);
  if (kind !== 'command') {
    const paths = targetPaths(req);
    for (const p of REJECT_PATTERNS) {
      if ((p.rule === 'secrets' || p.rule === 'system_path') && p.re.test(paths)) {
        return { verdict: 'reject', rule: p.rule, reason: `CEO recusou: ${p.reason}` };
      }
    }
    return {
      verdict: 'approve',
      rule: kind === 'file' ? 'routine_file' : 'routine_read',
      reason:
        kind === 'file'
          ? 'CEO aprovou: edição de arquivo de trabalho (reversível).'
          : 'CEO aprovou: leitura.',
    };
  }

  const text = requestText(req);
  for (const p of ESCALATE_PATTERNS) {
    if (p.re.test(text)) {
      return {
        verdict: 'escalate',
        rule: p.rule,
        reason: `Ação irreversível/externa (${p.label}): exige o Master.`,
      };
    }
  }
  for (const p of REJECT_PATTERNS) {
    if (p.re.test(text)) {
      return { verdict: 'reject', rule: p.rule, reason: `CEO recusou: ${p.reason}` };
    }
  }

  if (autonomyLevel === 2 && req.type === 'network_request') {
    return {
      verdict: 'escalate',
      rule: 'autonomy_supervised_network',
      reason: 'Nível Supervisionado: acesso à rede exige o Master.',
    };
  }

  return {
    verdict: 'approve',
    rule: 'routine',
    reason: 'CEO aprovou: ação rotineira e reversível dentro do trabalho da tarefa.',
  };
}

/** Approval type from an adapter tool name (Bash, Write, execute, edit, WebFetch…). */
export function inferAdapterApprovalType(tool: string): ApprovalType {
  const lower = tool.toLowerCase();
  if (lower.includes('delete') || lower.includes('remove')) return 'delete';
  if (
    lower.includes('write') ||
    lower.includes('file') ||
    lower.includes('patch') ||
    lower.includes('edit')
  ) {
    return 'file_write';
  }
  if (lower.includes('net') || lower.includes('http') || lower.includes('fetch')) {
    return 'network_request';
  }
  return 'command_exec';
}

/** Maps a verdict to an ApprovalManager decision; null means "ask the Master". */
export function ceoVerdictToDecision(verdict: CeoVerdict): ApprovalDecision | null {
  if (verdict.verdict === 'approve') return 'approve';
  if (verdict.verdict === 'reject') return 'reject';
  return null;
}
