import React from 'react';

const FontShowcase = () => {
  return (
    <div className="min-h-screen bg-bg">
      {/* Hero Section */}
      <section className="enterprise-section bg-gradient-to-br from-primary via-primary-light to-primary-lighter">
        <div className="enterprise-container">
          <div className="text-center space-y-8 py-20 animate-fade-in">
            <div className="inline-block">
              <span className="enterprise-badge enterprise-badge-gold text-sm">
                PREMIUM DESIGN SYSTEM
              </span>
            </div>
            <h1 className="text-6xl font-display font-bold text-text-inverse leading-tight">
              企业级设计系统
            </h1>
            <p className="text-xl text-slate-300 font-body max-w-2xl mx-auto leading-relaxed">
              专业、精致、独特 —— 为现代企业打造的高级视觉语言
            </p>
          </div>
        </div>
      </section>

      {/* Typography Philosophy */}
      <section className="enterprise-section">
        <div className="enterprise-container">
          <div className="text-center mb-16 animate-slide-up">
            <h2 className="text-4xl font-display font-bold text-primary mb-4">
              字体哲学
            </h2>
            <p className="text-lg text-text-secondary font-body max-w-3xl mx-auto">
              每一款字体都经过精心挑选，传达专业、信任与品质
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Display Font */}
            <div className="enterprise-card-elevated p-10 space-y-6 animate-slide-up" style={{animationDelay: '0.1s'}}>
              <div className="h-1 w-16 bg-gradient-to-r from-secondary to-secondary-light rounded-full"></div>
              <div>
                <span className="text-sm font-heading text-text-tertiary uppercase tracking-wider">Display</span>
                <h3 className="text-3xl font-display font-bold text-primary mt-2">
                  方正水云体
                </h3>
              </div>
              <p className="text-text-secondary font-body leading-relaxed">
                优雅流畅，如水云般轻盈灵动。用于品牌标识与核心标题，传递高端气质。
              </p>
              <div className="pt-6 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-display font-light text-2xl text-text-primary">轻盈</span>
                  <span className="text-xs text-text-tertiary font-body">Light 300</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-display text-2xl text-text-primary">常规</span>
                  <span className="text-xs text-text-tertiary font-body">Regular 400</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-2xl text-text-primary">加粗</span>
                  <span className="text-xs text-text-tertiary font-body">Bold 700</span>
                </div>
              </div>
            </div>

            {/* Heading Font */}
            <div className="enterprise-card-elevated p-10 space-y-6 animate-slide-up" style={{animationDelay: '0.2s'}}>
              <div className="h-1 w-16 bg-gradient-to-r from-primary-accent to-accent rounded-full"></div>
              <div>
                <span className="text-sm font-heading text-text-tertiary uppercase tracking-wider">Heading</span>
                <h3 className="text-3xl font-heading font-bold text-primary mt-2">
                  方正水黑体
                </h3>
              </div>
              <p className="text-text-secondary font-body leading-relaxed">
                现代简洁，力量感与可读性兼具。用于各级标题，建立清晰的信息层级。
              </p>
              <div className="pt-6 border-t border-slate-200 space-y-3">
                <h4 className="font-heading text-2xl text-text-primary">一级标题</h4>
                <h5 className="font-heading text-xl text-text-primary">二级标题</h5>
                <h6 className="font-heading text-lg text-text-primary">三级标题</h6>
              </div>
            </div>

            {/* Body Font */}
            <div className="enterprise-card-elevated p-10 space-y-6 animate-slide-up" style={{animationDelay: '0.3s'}}>
              <div className="h-1 w-16 bg-gradient-to-r from-accent to-accent-light rounded-full"></div>
              <div>
                <span className="text-sm font-heading text-text-tertiary uppercase tracking-wider">Body</span>
                <h3 className="text-3xl font-body font-bold text-primary mt-2">
                  方正书宋体
                </h3>
              </div>
              <p className="text-text-secondary font-body leading-relaxed">
                经典宋体，文化底蕴深厚。用于正文内容，提供舒适的长文阅读体验。
              </p>
              <div className="pt-6 border-t border-slate-200 space-y-3">
                <p className="font-body text-base text-text-primary leading-relaxed">
                  这是正文字体示例，具有良好的可读性和专业感。
                </p>
                <p className="font-body text-sm text-text-secondary leading-relaxed">
                  适合长篇内容阅读，传递信任与品质。
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Typography Scale */}
      <section className="enterprise-section bg-bg-secondary">
        <div className="enterprise-container">
          <div className="enterprise-card-elevated p-12">
            <h2 className="text-3xl font-display font-bold text-primary mb-12">字体层级系统</h2>
            <div className="space-y-8">
              {[
                { size: '6xl', px: '60px', label: '超大标题', example: '企业愿景' },
                { size: '5xl', px: '48px', label: '主标题', example: '产品介绍' },
                { size: '4xl', px: '36px', label: '大标题', example: '功能特性' },
                { size: '3xl', px: '30px', label: '中标题', example: '章节标题' },
                { size: '2xl', px: '24px', label: '小标题', example: '段落标题' },
                { size: 'xl', px: '20px', label: '强调文本', example: '重点内容' },
                { size: 'lg', px: '17px', label: '大正文', example: '引言摘要' },
                { size: 'base', px: '15px', label: '正文', example: '主要内容' },
                { size: 'sm', px: '14px', label: '辅助文本', example: '说明信息' },
                { size: 'xs', px: '12px', label: '标注文本', example: '备注提示' },
              ].map((item, index) => (
                <div
                  key={item.size}
                  className="flex items-center gap-8 pb-6 border-b border-slate-200 last:border-0 animate-slide-up"
                  style={{animationDelay: `${index * 0.05}s`}}
                >
                  <div className="w-32 flex-shrink-0">
                    <div className="text-xs font-heading text-text-tertiary uppercase tracking-wider mb-1">
                      {item.size}
                    </div>
                    <div className="text-sm text-text-secondary font-body">{item.px}</div>
                  </div>
                  <div className={`text-${item.size} font-display flex-grow`}>
                    {item.example}
                  </div>
                  <div className="text-sm text-text-tertiary font-body w-24 text-right">
                    {item.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Color System */}
      <section className="enterprise-section">
        <div className="enterprise-container">
          <div className="text-center mb-16">
            <h2 className="text-4xl font-display font-bold text-primary mb-4">
              配色系统
            </h2>
            <p className="text-lg text-text-secondary font-body">
              精心调配的色彩方案，传递专业与信任
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              { name: '主色调', desc: '深邃专业', color: 'bg-primary', hex: '#0f172a' },
              { name: '金色点缀', desc: '高端品质', color: 'bg-secondary', hex: '#d4af37' },
              { name: '青色强调', desc: '现代科技', color: 'bg-accent', hex: '#0891b2' },
              { name: '蓝色辅助', desc: '信任可靠', color: 'bg-primary-accent', hex: '#3b82f6' },
            ].map((item, index) => (
              <div key={item.name} className="enterprise-card p-6 space-y-4 animate-scale-in" style={{animationDelay: `${index * 0.1}s`}}>
                <div className={`h-32 ${item.color} rounded-lg shadow-lg`}></div>
                <div>
                  <h4 className="font-heading font-semibold text-lg text-primary">{item.name}</h4>
                  <p className="text-sm text-text-tertiary font-body mt-1">{item.desc}</p>
                  <p className="text-xs text-text-quaternary font-body mt-2 font-mono">{item.hex}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Component Showcase */}
      <section className="enterprise-section bg-bg-secondary">
        <div className="enterprise-container">
          <div className="enterprise-card-elevated p-12 space-y-12">
            <h2 className="text-3xl font-display font-bold text-primary">组件展示</h2>

            {/* Inputs */}
            <div className="space-y-4">
              <h3 className="text-xl font-heading font-semibold text-text-primary">输入框</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label className="text-sm font-heading text-text-secondary">企业名称</label>
                  <input type="text" placeholder="请输入企业名称" className="enterprise-input" />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-heading text-text-secondary">联系邮箱</label>
                  <input type="email" placeholder="example@company.com" className="enterprise-input" />
                </div>
              </div>
            </div>

            {/* Buttons */}
            <div className="space-y-4">
              <h3 className="text-xl font-heading font-semibold text-text-primary">按钮组件</h3>
              <div className="flex flex-wrap gap-4">
                <button className="enterprise-button">主要操作</button>
                <button className="enterprise-button-secondary">次要操作</button>
                <button className="enterprise-button-gold">高级功能</button>
              </div>
            </div>

            {/* Badges */}
            <div className="space-y-4">
              <h3 className="text-xl font-heading font-semibold text-text-primary">标签徽章</h3>
              <div className="flex flex-wrap gap-3">
                <span className="enterprise-badge">标准版</span>
                <span className="enterprise-badge-gold">企业版</span>
                <span className="enterprise-badge">专业版</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Content Example */}
      <section className="enterprise-section">
        <div className="enterprise-container">
          <div className="max-w-4xl mx-auto">
            <div className="enterprise-card-elevated p-16 space-y-8">
              <div className="space-y-4">
                <span className="enterprise-badge-gold">案例展示</span>
                <h2 className="text-4xl font-display font-bold text-primary leading-tight">
                  打造卓越的企业品牌形象
                </h2>
              </div>

              <div className="enterprise-divider"></div>

              <div className="space-y-6 font-body text-base text-text-secondary leading-relaxed">
                <p>
                  在当今竞争激烈的商业环境中，企业品牌形象的塑造至关重要。一个专业、精致的视觉设计系统，
                  不仅能够提升品牌认知度，更能传递企业的核心价值观与文化内涵。
                </p>
                <p>
                  我们的设计系统采用精心挑选的字体组合，将传统文化底蕴与现代设计理念完美融合。
                  方正水云体的优雅流畅、方正水黑体的现代简洁、方正书宋体的经典稳重，
                  三者相辅相成，构建起层次分明、和谐统一的视觉语言。
                </p>
                <p className="text-text-tertiary text-sm">
                  配合精致的配色方案与细腻的细节处理，为企业打造独特而专业的品牌形象。
                </p>
              </div>

              <div className="pt-8 flex gap-4">
                <button className="enterprise-button-gold">了解更多</button>
                <button className="enterprise-button-secondary">联系我们</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <section className="enterprise-section bg-primary text-text-inverse">
        <div className="enterprise-container text-center py-12">
          <p className="font-display text-lg">
            专业 · 精致 · 独特
          </p>
          <p className="font-body text-sm text-slate-400 mt-4">
            Enterprise Design System © 2024
          </p>
        </div>
      </section>
    </div>
  );
};

export default FontShowcase;
