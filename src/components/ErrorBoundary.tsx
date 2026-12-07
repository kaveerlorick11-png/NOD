import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, LogOut } from 'lucide-react';
import { signOutUser } from '../services/authClient';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorCode: string;
  errorMessage: string;
  operationContext: string;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      errorCode: '',
      errorMessage: '',
      operationContext: '',
    };
  }

  static getDerivedStateFromError(error: Error): State {
    const rawCode = (error as { code?: unknown })?.code;
    let code = typeof rawCode === 'string' ? rawCode : '';
    let message = error.message || 'An unexpected application error occurred.';
    let context = '';

    try {
      const parsed = JSON.parse(message);
      if (parsed && typeof parsed === 'object' && 'error' in parsed) {
        if (typeof parsed.code === 'string' && parsed.code) {
          code = parsed.code;
        }
        message = String(parsed.error);
        if (parsed.operationType || parsed.path) {
          context = `${parsed.operationType || 'operation'} · ${parsed.path || 'workspace'}`;
        }
      }
    } catch {
      // plain error message
    }

    return {
      hasError: true,
      errorCode: code,
      errorMessage: message,
      operationContext: context,
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Workspace ErrorBoundary caught error:', error, errorInfo);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleSignOutAndReload = async () => {
    try {
      await signOutUser();
    } catch {
      // ignore
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isPermissionError =
      this.state.errorMessage.toLowerCase().includes('missing or insufficient permissions') ||
      this.state.errorMessage.toLowerCase().includes('permission-denied');

    return (
      <div className="min-h-screen bg-[#f3f6fa] flex items-center justify-center p-6 font-sans text-[#263449]">
        <div className="max-w-lg w-full bg-white border border-[#d9e2ed] rounded-[12px] p-8 shadow-[0_14px_40px_rgba(20,37,61,0.09)]">
          <div className="flex items-center gap-3 mb-5 pb-4 border-b border-[#edf2f7]">
            <span className="bg-white border border-[#e4ecf5] rounded-[6px] px-2 py-1 flex items-center justify-center shrink-0">
              <img
                src="/assets/aistudio/Nicholas_O_Dwyer_Logo_fbf1924d.jpg"
                alt="Nicholas O'Dwyer"
                className="h-[28px] w-auto object-contain block"
              />
            </span>
            <div>
              <div className="text-[15px] font-bold text-[#14253d]">
                Nicholas O&apos;Dwyer
              </div>
              <div className="text-[11px] text-[#6c7e90]">
                Information Delivery Plan (MIDP/TIDP)
              </div>
            </div>
          </div>

          <div className="flex items-start gap-3 mb-4">
            <div className="w-10 h-10 rounded-full bg-[#fdf2f2] border border-[#f5c2c5] text-[#b73b42] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-[18px] font-bold text-[#14253d] m-0">
                {isPermissionError ? 'Workspace Permission Error' : 'Worksharing Sync Interrupted'}
              </h1>
              <p className="text-[13px] text-[#6c7e90] mt-1 m-0 leading-relaxed">
                {isPermissionError
                  ? 'Your current workspace role does not allow this operation, or your account permissions were recently updated by an Administrator.'
                  : 'Something went wrong while syncing with the MIDP/TIDP workspace server.'}
              </p>
            </div>
          </div>

          <div className="bg-[#f8fafc] border border-[#dce6f2] rounded-[7px] p-3 mb-5 text-[12px]">
            {(this.state.errorCode || this.state.operationContext) && (
              <div className="font-mono text-[11px] text-[#475e77] mb-1">
                {[this.state.errorCode, this.state.operationContext]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
            <div className="text-[#9c3239] font-medium break-words">
              {this.state.errorMessage}
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] py-2.5 px-4 text-[13px] font-bold cursor-pointer inline-flex items-center justify-center gap-2 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reload Workspace</span>
            </button>
            <button
              type="button"
              onClick={this.handleSignOutAndReload}
              className="bg-white hover:bg-[#f8fafc] text-[#263449] border border-[#cbd6e4] rounded-[6px] py-2.5 px-4 text-[13px] font-bold cursor-pointer inline-flex items-center justify-center gap-2 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
