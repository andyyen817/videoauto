import { useState, useEffect, useCallback } from 'react';
import type { Material } from '../types/material';
import { materialsService } from '../services/materialsService';

export function useMaterials(projectPath: string) {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);

  const loadMaterials = useCallback(async () => {
    setLoading(true);
    setError(null);
    // 重置选中的标签，避免切换项目时显示错误的过滤结果
    setSelectedLabel(null);
    try {
      const data = await materialsService.getSegments(projectPath);
      setMaterials(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load materials');
    } finally {
      setLoading(false);
    }
  }, [projectPath]);

  const deleteMaterial = useCallback(async (id: string) => {
    const success = await materialsService.deleteSegment(id);
    if (success) {
      setMaterials((prev) => prev.filter((m) => m.id !== id));
    }
    return success;
  }, []);

  const filteredMaterials = selectedLabel
    ? materials.filter((m) => m.label === selectedLabel)
    : materials;

  // 获取所有唯一的标签
  const labels = Array.from(new Set(materials.map((m) => m.label)));

  useEffect(() => {
    loadMaterials();
  }, [loadMaterials]);

  return {
    materials: filteredMaterials,
    allMaterials: materials,
    loading,
    error,
    labels,
    selectedLabel,
    setSelectedLabel,
    loadMaterials,
    deleteMaterial,
  };
}
