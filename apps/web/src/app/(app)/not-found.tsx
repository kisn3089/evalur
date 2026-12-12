import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { EmptyState } from '@astryxdesign/core/EmptyState';

export default function NotFound() {
  return (
    <Center axis="both" padding={10} minHeight="60dvh">
      <EmptyState
        title="찾을 수 없는 페이지입니다"
        description="주소가 바뀌었거나 볼 수 없는 설문일 수 있습니다."
        actions={<Button label="처음으로" href="/" />}
      />
    </Center>
  );
}
