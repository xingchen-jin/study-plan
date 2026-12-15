import React from 'react';

interface State {
  error: Error | null;
}

/** 兜底：渲染异常时给出恢复入口，避免整页空白 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('[app] render error', error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24 }}>
        <div
          style={{
            maxWidth: 460,
            padding: '22px 24px',
            borderRadius: 16,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--shadow-md)'
          }}
        >
          <div style={{ fontSize: '1rem', fontWeight: 600, marginBottom: 8, fontFamily: 'var(--font-title)' }}>
            页面遇到了一点问题
          </div>
          <p style={{ fontSize: '0.8125rem', color: 'var(--text-2)', lineHeight: 1.7, margin: '0 0 6px' }}>
            可以先重新加载；如果反复出现，多半是本地数据异常，可导出备份后清空数据再试。
          </p>
          <pre
            style={{
              fontSize: '0.6875rem',
              color: 'var(--text-3)',
              background: 'var(--surface-2)',
              padding: '8px 10px',
              borderRadius: 8,
              overflow: 'auto',
              maxHeight: 120
            }}
          >
            {this.state.error.message}
          </pre>
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button className="btn btn-primary" onClick={() => location.reload()}>
              重新加载
            </button>
            <button
              className="btn"
              onClick={() => {
                try {
                  const raw = localStorage.getItem('app-data');
                  if (raw) {
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
                    a.download = '学习计划-紧急备份.json';
                    a.click();
                  }
                } catch {
                  /* ignore */
                }
              }}
            >
              导出备份
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                if (!confirm('确定清空本地数据并重新加载？此操作不可恢复。')) return;
                indexedDB.deleteDatabase('study-plan-db');
                localStorage.removeItem('app-data');
                location.reload();
              }}
            >
              清空数据
            </button>
          </div>
        </div>
      </div>
    );
  }
}
