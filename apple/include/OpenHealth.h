#pragma once
#include <stddef.h>
#include <stdint.h>

typedef struct OHIndex OHIndex;
OHIndex *oh_index_new(void);
// Serialize access to each index. Input buffers are borrowed only during the call.
// The caller must release the UTF-8 JSON result with oh_string_free.
char *oh_execute(OHIndex *index, const char *request, const uint8_t *bytes, size_t length);
void oh_string_free(char *result);
void oh_index_free(OHIndex *index);

typedef struct OHImaging OHImaging;
OHImaging *oh_imaging_new(void);
void oh_imaging_free(OHImaging *handle);
// Same borrowing and serialization rules as oh_execute. Release errors with
// oh_string_free and binary results with oh_buffer_free using the original length.
uint8_t *oh_imaging_execute(OHImaging *handle, const char *command, const uint8_t *bytes,
                            size_t len, size_t *out_len, char **error);
void oh_buffer_free(uint8_t *result, size_t len);
