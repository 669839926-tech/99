import React, { useState } from 'react';

interface CampusPlayerAvatarProps {
  avatar?: string;
  name: string;
  gender?: '男' | '女';
  sizeClass?: string;
  textClass?: string;
  className?: string;
}

export const CampusPlayerAvatar: React.FC<CampusPlayerAvatarProps> = ({
  avatar,
  name,
  gender,
  sizeClass = 'w-9 h-9 md:w-10 md:h-10',
  textClass = 'text-xs',
  className = '',
}) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const src = typeof avatar === 'string' ? avatar.trim() : '';
  const initial = (name || '?').trim().slice(0, 1);
  const imgError = Boolean(src && failedSrc === src);

  if (src && !imgError) {
    return (
      <img
        src={src}
        alt={name}
        onError={() => setFailedSrc(src)}
        className={`${sizeClass} rounded-full object-cover border border-gray-200 bg-gray-100 shrink-0 ${className}`}
      />
    );
  }

  const fallbackBg =
    gender === '女'
      ? 'bg-pink-50 text-pink-600 border-pink-200'
      : 'bg-gray-100 text-gray-600 border-gray-200';

  return (
    <div
      className={`${sizeClass} rounded-full border flex items-center justify-center font-black select-none shrink-0 ${fallbackBg} ${textClass} ${className}`}
      title={name}
    >
      {initial}
    </div>
  );
};
