// Message de session affiché une seule fois (session expirée, compte supprimé).

import { useEffect, useState } from 'react';
import { clearNotice, getNotice, type SessionNotice } from '../session';

export function useNoticeOnce(kind: SessionNotice): boolean {
  const [shown] = useState(() => getNotice() === kind);
  useEffect(() => {
    if (shown) {
      clearNotice();
    }
  }, [shown]);
  return shown;
}
