import { memo } from "react";

// Only build syntax spans when this view is mounted. Large resources stay plain text.
export const JsonView = memo(function JsonView({ text }: { text: string }) {
  return (
    <pre tabIndex={0}>
      <code>
        {text.length > 100000
          ? text
          : text.split("\n").map((line, i) => {
              const key = line.match(/^(\s*".*?":)(.*)$/);
              return (
                <span key={i}>
                  {key ? (
                    <>
                      <b>{key[1]}</b>
                      {key[2]}
                    </>
                  ) : (
                    line
                  )}
                  {"\n"}
                </span>
              );
            })}
      </code>
    </pre>
  );
});
