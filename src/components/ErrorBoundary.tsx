import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'حدث خطأ غير متوقع في عرض الصفحة.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#E5E3DC] rounded-xl p-8 text-center">
            <h2 className="text-xl font-bold text-[#141413] mb-3">
              تعذر إتمام العملية
            </h2>
            <p className="text-sm text-[#5C5A54] leading-relaxed mb-6">
              حدث خطأ أثناء تحميل البيانات أو التحقق من الصلاحيات. يمكنك إعادة تحميل الصفحة والمحاولة مرة أخرى.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 bg-[#0F5C4D] text-white text-sm font-medium rounded-lg hover:bg-[#0A4237] transition-colors whitespace-nowrap shrink-0"
            >
              إعادة تحميل المتجر
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
