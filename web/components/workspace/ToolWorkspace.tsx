import React from 'react';

type ToolWorkspaceProps = {
  tool: { serverOnly?: boolean };
  account: boolean;
  Lock: any;
};

export default function ToolWorkspace({ tool, account, Lock }: ToolWorkspaceProps) {
  return tool.serverOnly ? (
    <div className="notice notice--info">
      <Lock size={16} aria-hidden="true" />
      <div>
        {account ? (
          <>
            <strong>Encrypted processing.</strong> Sign in to enable secure cloud processing.
          </>
        ) : (
          <a href="/login">Sign in</a>
        )}{" "}\n                        first - nothing is sent until you do.
      </div>
    </div>
  ) : null;
}