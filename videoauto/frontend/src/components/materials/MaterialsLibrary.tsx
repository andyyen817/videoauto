import React, { useRef, useState } from 'react';
import { Plus, Loader2, AlertCircle, Upload } from 'lucide-react';
import { useMaterials } from '../../hooks/useMaterials';
import { AssetCard } from './AssetCard';
import { API_BASE } from '../../services/api';

interface MaterialsLibraryProps {
  projectPath: string;
}

export const MaterialsLibrary: React.FC<MaterialsLibraryProps> = ({ projectPath }) => {
  const {
    materials,
    allMaterials,
    loading,
    error,
    labels,
    selectedLabel,
    setSelectedLabel,
    loadMaterials,
    deleteMaterial,
  } = useMaterials(projectPath);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const handleDelete = async (id: string) => {
    await deleteMaterial(id);
  };

  const handleAddMaterialClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('video', files[0]);
      formData.append('projectPath', projectPath);

      const response = await fetch(`${API_BASE}/api/library/upload-video`, {
        method: 'POST',
        body: formData,
      });

      if (response.ok) {
        const uploadResult = await response.json();

        if (uploadResult.success && uploadResult.video) {
          // 步骤2: 调用智能分析 API
          console.log('📹 视频上传成功，开始智能分析...');

          const analyzeResponse = await fetch(`${API_BASE}/api/library/analyze-videos`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              videoPaths: [uploadResult.video.path],
              projectPath: projectPath,
              projectSettings: {},
              options: {
                minSegmentLength: 5,
                maxSegmentLength: 30
              }
            })
          });

          const analyzeResult = await analyzeResponse.json();

          if (analyzeResult.success) {
            console.log(`✅ 智能分析完成！生成了 ${analyzeResult.segments?.length || 0} 个素材片段`);
            // 刷新素材列表
            await loadMaterials();
          } else {
            console.error('分析失败:', analyzeResult.message);
            alert('视频上传成功，但分析失败: ' + (analyzeResult.message || '未知错误'));
          }
        }
      } else {
        const errorData = await response.json();
        console.error('上传失败:', errorData);
        alert('上传失败: ' + (errorData.error || '未知错误'));
      }
    } catch (err) {
      console.error('上传出错:', err);
      alert('上传出错，请重试');
    } finally {
      setUploading(false);
      // 清空文件输入，允许重复上传同一文件
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  if (loading && materials.length === 0) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="animate-spin text-notion-text-tertiary" size={32} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center gap-2.5 text-red-600 bg-red-50 p-4 rounded-lg border border-red-100">
        <AlertCircle size={20} />
        <span className="text-sm">{error}</span>
      </div>
    );
  }

  return (
    <div className="relative">
      {/* Loading overlay when switching projects */}
      {loading && materials.length > 0 && (
        <div className="absolute inset-0 bg-white/60 backdrop-blur-sm z-10 flex items-center justify-center rounded-lg">
          <div className="bg-white shadow-lg rounded-lg px-4 py-3 flex items-center gap-3">
            <Loader2 className="animate-spin text-notion-text-tertiary" size={20} />
            <span className="text-sm text-notion-text-secondary">加载中...</span>
          </div>
        </div>
      )}

      {/* Filter Tabs */}
      {labels.length > 0 && (
        <div className="flex items-center gap-2 mb-6 flex-wrap">
          <button
            onClick={() => setSelectedLabel(null)}
            className={`px-3.5 py-2 text-sm rounded-md font-medium transition-all duration-150 ${
              selectedLabel === null
                ? 'bg-notion-text-primary text-white shadow-notion'
                : 'bg-notion-surface text-notion-text-secondary hover:bg-notion-hover hover:text-notion-text-primary border border-notion-border-light'
            }`}
          >
            全部 <span className="opacity-60">({allMaterials.length})</span>
          </button>
          {labels.map((label) => {
            const count = allMaterials.filter((m) => m.label === label).length;
            return (
              <button
                key={label}
                onClick={() => setSelectedLabel(label)}
                className={`px-3.5 py-2 text-sm rounded-md font-medium transition-all duration-150 ${
                  selectedLabel === label
                    ? 'bg-notion-text-primary text-white shadow-notion'
                    : 'bg-notion-surface text-notion-text-secondary hover:bg-notion-hover hover:text-notion-text-primary border border-notion-border-light'
                }`}
              >
                {label} <span className="opacity-60">({count})</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Materials Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {materials.map((asset) => (
          <AssetCard
            key={asset.id}
            asset={asset}
            onDelete={handleDelete}
          />
        ))}

        {/* Add Material Card */}
        <div
          onClick={handleAddMaterialClick}
          className="border-2 border-dashed border-notion-border rounded-lg flex flex-col items-center justify-center p-6 text-notion-text-tertiary hover:bg-notion-surface hover:border-notion-text-secondary hover:text-notion-text-secondary cursor-pointer transition-all duration-150 min-h-[180px] group"
        >
          {uploading ? (
            <>
              <Loader2 size={24} className="mb-2 animate-spin" />
              <span className="text-sm font-medium">上传中...</span>
            </>
          ) : (
            <>
              <Upload size={24} className="mb-2 group-hover:scale-110 transition-transform duration-150" />
              <span className="text-sm font-medium">添加素材</span>
              <span className="text-xs text-notion-text-tertiary mt-1">支持 MP4, MOV 等视频格式</span>
            </>
          )}
        </div>

        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="video/*"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>

      {/* Empty state message */}
      {materials.length === 0 && !uploading && (
        <div className="text-center py-8 col-span-full">
          <div className="text-notion-text-tertiary text-sm">
            {selectedLabel ? `没有"${selectedLabel}"类型的素材` : '点击上方按钮添加第一个素材'}
          </div>
        </div>
      )}
    </div>
  );
};
